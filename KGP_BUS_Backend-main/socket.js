import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { pool } from './config/db.js';
import { isAllowedOrigin } from './config/origins.js';
import { setLiveBusLocation, setLiveUserLocation, queueLocationForBatchInsert } from './config/redis.js';

let io = null;
const driverHeartbeats = new Map(); // busId -> lastPingTime

export const isValidLocation = ({ latitude, longitude }) =>
    [latitude, longitude].every((value) =>
        (typeof value === 'number' || (typeof value === 'string' && value.trim()))
        && Number.isFinite(Number(value))
    ) && Math.abs(Number(latitude)) <= 90 && Math.abs(Number(longitude)) <= 180;

export const broadcastBusLocation = (location) => {
    driverHeartbeats.set(String(location.busId), Date.now());
    io?.to('active_buses').to(`bus_${location.busId}`).to('admin_user_tracking')
        .emit('bus_location_changed', location);
};

export const initSocket = (httpServer) => {
    io = new Server(httpServer, {
        cors: {
            origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
            methods: ["GET", "POST"],
            credentials: true
        },
        allowRequest: (req, callback) => callback(null, isAllowedOrigin(req.headers.origin)),
        pingTimeout: 10000,
        pingInterval: 5000
    });

    io.on('connection', (socket) => {
        const getSocketUser = () => {
            try {
                return jwt.verify(socket.handshake.auth.token, process.env.JWT_SECRET || process.env.JWT_KEY);
            } catch {
                return null;
            }
        };

        const canUpdateBus = async (busId) => {
            const user = getSocketUser();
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

        // Room Subscriptions
        socket.on('join_room', (roomName) => {
            if (roomName === 'active_buses') socket.join(roomName);
        });

        socket.on('leave_room', (roomName) => {
            socket.leave(roomName);
        });

        socket.on('subscribe_bus', (busId) => {
            socket.join(`bus_${busId}`);
        });

        socket.on('unsubscribe_bus', (busId) => {
            socket.leave(`bus_${busId}`);
        });

        socket.on('subscribe_admin_tracking', () => {
            if (getSocketUser()?.role === 'admin') socket.join('admin_user_tracking');
        });

        // Driver Live Location Update
        socket.on('driver_location_update', async (data) => {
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

            // 1. Write to Redis In-Memory Cache (<1ms)
            await setLiveBusLocation(data.busId, locationPayload);

            // 2. Queue for 30s Database Batching
            queueLocationForBatchInsert('bus', locationPayload);

            // 3. Broadcast to all subscribed passengers & Admin
            broadcastBusLocation(locationPayload);
        });

        // Driver Heartbeat Ping
        socket.on('driver_ping', async (data) => {
            if (data && await canUpdateBus(data.busId)) {
                driverHeartbeats.set(String(data.busId), Date.now());
                socket.emit('driver_pong', { status: 'ONLINE', timestamp: Date.now() });
            }
        });

        // Passenger / User Live Location Update
        socket.on('user_location_update', async (data) => {
            const user = getSocketUser();
            if (!user || !data || !isValidLocation(data) || String(user.userId) !== String(data.userId)) return;

            const userPayload = {
                userId: data.userId,
                username: data.username || `User #${data.userId}`,
                role: user.role,
                latitude: parseFloat(data.latitude),
                longitude: parseFloat(data.longitude),
                timestamp: new Date().toISOString()
            };

            // 1. Write to Redis
            await setLiveUserLocation(data.userId, userPayload);

            // 2. Queue for 30s DB batch
            queueLocationForBatchInsert('user', userPayload);

            // 3. Broadcast to Admin tracking room
            io.to('admin_user_tracking').emit('user_location_changed', userPayload);
        });

        // Broadcast Notification Event
        socket.on('send_system_announcement', (data) => {
            if (getSocketUser()?.role === 'admin') io.emit('system_notification', data);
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

export const getIO = () => {
    if (!io) {
        throw new Error('Socket.io not initialized!');
    }
    return io;
};
