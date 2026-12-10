import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { pool } from './config/db.js';
import { isAllowedAccount } from './config/access.js';
import { isAllowedOrigin } from './config/origins.js';
import { setLiveBusLocation, setLiveUserLocation, queueLocationForBatchInsert } from './config/redis.js';

let io = null;
const driverHeartbeats = new Map(); // busId -> lastPingTime

export const isValidLocation = ({ latitude, longitude }) =>
    [latitude, longitude].every((value) =>
        (typeof value === 'number' || (typeof value === 'string' && value.trim()))
        && Number.isFinite(Number(value))
    ) && Math.abs(Number(latitude)) <= 90 && Math.abs(Number(longitude)) <= 180;

const usesDatabaseRelay = Boolean(process.env.VERCEL || process.env.SOCKET_DB_RELAY === 'true');
const relayChannel = 'kgp_bus_socket_events';
let relaySubscription;

const emitLocally = ({ rooms, event, payload }) => {
    if (event === 'bus_location_changed') {
        driverHeartbeats.set(String(payload.busId), Date.now());
    }
    if (rooms.length) io.to(rooms).emit(event, payload);
    else io.emit(event, payload);
};

const subscribeToRelay = () => {
    relaySubscription ??= (async () => {
        const client = await pool.connect();
        client.on('notification', ({ channel, payload }) => {
            if (channel === relayChannel && payload) emitLocally(JSON.parse(payload));
        });
        client.once('error', () => {
            relaySubscription = undefined;
            client.release(true);
            for (const socket of io.sockets.sockets.values()) socket.conn.close();
        });
        try {
            await client.query('LISTEN kgp_bus_socket_events');
        } catch (error) {
            client.release(true);
            throw error;
        }
    })().catch((error) => {
        relaySubscription = undefined;
        throw error;
    });
    return relaySubscription;
};

const publishEvent = async (rooms, event, payload) => {
    const message = { rooms, event, payload };
    if (usesDatabaseRelay) {
        await pool.query('SELECT pg_notify($1, $2)', [relayChannel, JSON.stringify(message)]);
    } else {
        emitLocally(message);
    }
};

export const broadcastBusLocation = (location) =>
    publishEvent(['active_buses', `bus_${location.busId}`, 'admin_user_tracking'], 'bus_location_changed', location);

export const broadcastTripStatus = (trip) =>
    publishEvent(['active_buses', `bus_${trip.busId}`], 'trip_status_changed', trip);

export const initSocket = (httpServer) => {
    io = new Server(httpServer, {
        cors: {
            origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
            methods: ["GET", "POST"],
            credentials: true
        },
        allowRequest: (req, callback) => callback(null, isAllowedOrigin(req.headers.origin)),
        transports: usesDatabaseRelay ? ['websocket'] : ['polling', 'websocket'],
        pingTimeout: 10000,
        pingInterval: 5000
    });

    const getSocketUser = (socket) => {
        try {
            const user = jwt.verify(socket.handshake.auth.token, process.env.JWT_SECRET || process.env.JWT_KEY);
            return isAllowedAccount(user.email) ? user : null;
        } catch {
            return null;
        }
    };

    io.use(async (socket, next) => {
        if (!getSocketUser(socket)) return next(new Error('Authentication required'));
        try {
            if (usesDatabaseRelay) await subscribeToRelay();
            next();
        } catch {
            next(new Error('Live tracking temporarily unavailable'));
        }
    });

    io.on('connection', (socket) => {
        // Close the session when its JWT expires, including passive room subscriptions.
        const expiresAt = getSocketUser(socket)?.exp;
        if (expiresAt) {
            const expiryTimer = setTimeout(() => socket.disconnect(true), Math.max(0, expiresAt * 1000 - Date.now()));
            socket.once('disconnect', () => clearTimeout(expiryTimer));
        }

        const canUpdateBus = async (busId) => {
            const user = getSocketUser(socket);
            if (user?.role !== 'driver' || !Number.isSafeInteger(Number(busId)) || Number(busId) <= 0) return false;
            try {
                const result = await pool.query(
                    'SELECT 1 FROM bus_drivers WHERE user_id = $1 AND bus_id = $2',
                    [user.userId, busId]
                );
                return result.rowCount > 0;
            } catch (error) {
                console.error('Driver assignment lookup failed:', error.message);
                return false;
            }
        };

        const runSocketWrite = (event, handler) => {
            socket.on(event, async (data) => {
                try {
                    await handler(data);
                } catch (error) {
                    console.error(`Socket event ${event} failed:`, error.code || error.name);
                }
            });
        };

        // Room Subscriptions
        socket.on('join_room', (roomName) => {
            if (roomName === 'active_buses') socket.join(roomName);
        });

        socket.on('leave_room', (roomName) => {
            socket.leave(roomName);
        });

        socket.on('subscribe_bus', async (busId, acknowledge) => {
            if (!Number.isSafeInteger(Number(busId)) || Number(busId) <= 0) return;
            await socket.join(`bus_${Number(busId)}`);
            if (typeof acknowledge === 'function') acknowledge();
        });

        socket.on('unsubscribe_bus', (busId) => {
            socket.leave(`bus_${busId}`);
        });

        socket.on('subscribe_admin_tracking', () => {
            if (getSocketUser(socket)?.role === 'admin') socket.join('admin_user_tracking');
        });

        // Driver Live Location Update
        runSocketWrite('driver_location_update', async (data) => {
            if (!data || !isValidLocation(data) || !await canUpdateBus(data.busId)) return;

            // Record driver heartbeat
            driverHeartbeats.set(String(data.busId), Date.now());

            const locationPayload = {
                busId: data.busId,
                latitude: parseFloat(data.latitude),
                longitude: parseFloat(data.longitude),
                speed: parseFloat(data.speed || 0),
                heading: parseFloat(data.heading || 0),
                timestamp: new Date().toISOString()
            };

            if (usesDatabaseRelay) {
                await pool.query(
                    'INSERT INTO locations (bus_id, latitude, longitude) VALUES ($1, $2, $3)',
                    [data.busId, locationPayload.latitude, locationPayload.longitude]
                );
            } else {
                await setLiveBusLocation(data.busId, locationPayload);
                queueLocationForBatchInsert('bus', locationPayload);
            }
            await broadcastBusLocation(locationPayload);
        });

        // Driver Heartbeat Ping
        socket.on('driver_ping', async (data) => {
            if (data && await canUpdateBus(data.busId)) {
                driverHeartbeats.set(String(data.busId), Date.now());
                socket.emit('driver_pong', { status: 'ONLINE', timestamp: Date.now() });
            }
        });

        // Passenger / User Live Location Update
        runSocketWrite('user_location_update', async (data) => {
            const user = getSocketUser(socket);
            if (!user || !data || !isValidLocation(data) || String(user.userId) !== String(data.userId)) return;

            const userPayload = {
                userId: data.userId,
                username: data.username || `User #${data.userId}`,
                role: user.role,
                latitude: parseFloat(data.latitude),
                longitude: parseFloat(data.longitude),
                timestamp: new Date().toISOString()
            };

            if (usesDatabaseRelay) {
                await pool.query(
                    'INSERT INTO user_locations (user_id, latitude, longitude) VALUES ($1, $2, $3)',
                    [user.userId, userPayload.latitude, userPayload.longitude]
                );
            } else {
                await setLiveUserLocation(user.userId, userPayload);
                queueLocationForBatchInsert('user', userPayload);
            }
            await publishEvent(['admin_user_tracking'], 'user_location_changed', userPayload);
        });

        // Broadcast Notification Event
        runSocketWrite('send_system_announcement', async (data) => {
            if (getSocketUser(socket)?.role === 'admin') await publishEvent([], 'system_notification', data);
        });

        socket.on('disconnect', () => {
            // Socket disconnected
        });
    });

    // Monitor Driver Heartbeats for Offline / Low-Network detection
    setInterval(() => {
        const now = Date.now();
        driverHeartbeats.forEach((lastPing, busId) => {
            if (now - lastPing > 15000) { // 15 seconds without ping/update
                driverHeartbeats.delete(busId);
                io.to(`bus_${busId}`).to('admin_user_tracking').emit('bus_network_status', {
                    busId,
                    status: 'SIGNAL_WEAK',
                    lastSeenMsAgo: now - lastPing
                });
            }
        });
    }, 5000);

    return io;
};
