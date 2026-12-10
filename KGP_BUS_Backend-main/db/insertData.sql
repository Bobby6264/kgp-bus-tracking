-- Optional course demo data. Run once on a database with no buses or stops.
BEGIN;
SET LOCAL search_path TO kgp_bus_track;
LOCK TABLE buses, bus_stops IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM buses) OR EXISTS (SELECT 1 FROM bus_stops) THEN
        RAISE EXCEPTION 'Demo data requires empty buses and bus_stops tables';
    END IF;
END;
$$;

INSERT INTO bus_stops (name, latitude, longitude) VALUES
('Main Gate', 22.3190, 87.3091),
('Tech Market', 22.3150, 87.3110),
('Halls of Residence', 22.3170, 87.3180),
('Library', 22.3210, 87.3090),
('Academic Complex', 22.3195, 87.3085),
('Hospital', 22.3230, 87.3120),
('Lakeside', 22.3160, 87.3200);

INSERT INTO buses (name) VALUES
('KGP Express 1'),
('KGP Express 2'),
('Campus Shuttle 1'),
('Campus Shuttle 2'),
('Night Service');

WITH demo_buses AS (
    SELECT id, row_number() OVER (ORDER BY id) AS ordinal FROM buses
), demo_stops AS (
    SELECT id, row_number() OVER (ORDER BY id) AS ordinal FROM bus_stops
)
INSERT INTO routes (bus_id, bus_stop_id, stop_order)
SELECT demo_buses.id, demo_stops.id, mapping.stop_order
FROM (VALUES
(1, 1, 1), (1, 2, 2), (1, 3, 3), (1, 4, 4), (1, 5, 5),
(2, 1, 1), (2, 4, 2), (2, 5, 3), (2, 6, 4),
(3, 2, 1), (3, 3, 2), (3, 7, 3), (3, 4, 4),
(4, 1, 1), (4, 2, 2), (4, 6, 3), (4, 7, 4),
(5, 1, 1), (5, 3, 2), (5, 7, 3)
) AS mapping(bus_no, stop_no, stop_order)
JOIN demo_buses ON demo_buses.ordinal = mapping.bus_no
JOIN demo_stops ON demo_stops.ordinal = mapping.stop_no;

INSERT INTO bus_start_time (bus_id, start_time, rep_no)
SELECT id, TIME '08:00', 1 FROM buses;
COMMIT;
