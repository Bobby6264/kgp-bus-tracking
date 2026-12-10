-- Create schema if it doesn't exist
CREATE SCHEMA IF NOT EXISTS kgp_bus_track;

-- Set search path
SET search_path TO kgp_bus_track;

-- Create users table (renamed from user to avoid reserved keyword)
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(100) NOT NULL,
    password VARCHAR(100) NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    role VARCHAR(100) NOT NULL DEFAULT 'user',
    check(role in ('user', 'admin', 'driver')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create bus stops table
CREATE TABLE IF NOT EXISTS bus_stops (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    latitude DECIMAL(10, 6) NOT NULL,
    longitude DECIMAL(10, 6) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create buses table
CREATE TABLE IF NOT EXISTS buses (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    stops_cleared INT DEFAULT 0,
    totalRep integer DEFAULT 1,
    currentRep integer DEFAULT 1
);

-- Create routes table (connecting buses and stops)
CREATE TABLE IF NOT EXISTS routes (
    id SERIAL PRIMARY KEY,
    bus_id INTEGER REFERENCES buses(id),
    bus_stop_id INTEGER REFERENCES bus_stops(id),
    stop_order INTEGER NOT NULL,
    UNIQUE(bus_id, bus_stop_id, stop_order),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    time_from_start DECIMAL(10, 2) NOT NULL DEFAULT 0
);

-- Create bus start time table
CREATE TABLE IF NOT EXISTS bus_start_time (
    id SERIAL PRIMARY KEY,
    bus_id INTEGER REFERENCES buses(id) ON DELETE CASCADE,
    start_time TIME NOT NULL DEFAULT CURRENT_TIME,
    rep_no INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Upgrade databases initialized with the original course schema.
ALTER TABLE bus_start_time ADD COLUMN IF NOT EXISTS id SERIAL PRIMARY KEY;
ALTER TABLE bus_start_time ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
CREATE UNIQUE INDEX IF NOT EXISTS idx_bus_start_time_bus_rep ON bus_start_time(bus_id, rep_no);

-- Create bus drivers table
CREATE TABLE IF NOT EXISTS bus_drivers (
    user_id INTEGER REFERENCES users(id),
    bus_id INTEGER REFERENCES buses(id),
    UNIQUE (user_id, bus_id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create user locations table
CREATE TABLE IF NOT EXISTS user_locations (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id),
    latitude DECIMAL(10, 6) NOT NULL,
    longitude DECIMAL(10, 6) NOT NULL,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create locations table
CREATE TABLE IF NOT EXISTS locations (
    id SERIAL PRIMARY KEY,
    bus_id INTEGER REFERENCES buses(id),
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    latitude DECIMAL(10, 6) NOT NULL,
    longitude DECIMAL(10, 6) NOT NULL
);

-- Create index on timestamp for better performance
CREATE INDEX IF NOT EXISTS idx_locations_timestamp 
ON locations(timestamp);

-- Create cancelled trips table
CREATE TABLE IF NOT EXISTS cancelled_trips (
    id SERIAL PRIMARY KEY,
    bus_id INTEGER REFERENCES buses(id) ON DELETE CASCADE,
    rep_no INTEGER DEFAULT 1,
    trip_date DATE DEFAULT CURRENT_DATE,
    start_time TIME,
    cancelled_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    reason TEXT DEFAULT 'Trip cancelled by driver/admin',
    UNIQUE (bus_id, rep_no, trip_date)
);

CREATE INDEX IF NOT EXISTS idx_loc_bus_composite ON locations(bus_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_user_loc_composite ON user_locations(user_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_routes_bus_stop ON routes(bus_id, stop_order);
CREATE INDEX IF NOT EXISTS idx_bus_drivers_user ON bus_drivers(user_id);
