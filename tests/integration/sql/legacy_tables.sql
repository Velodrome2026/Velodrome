-- Test-only copy of the legacy tables the importer reads and writes (columns as in
-- NewVelodromeDatabase, generated from the dev backup on 2026-11-14). Created only when missing,
-- i.e. in the empty CI database. Not a migration: the real schema is the baseline (0001).

IF OBJECT_ID(N'dbo.cyclists', N'U') IS NULL
CREATE TABLE dbo.cyclists (
    [cyclist_id] int IDENTITY(1,1) NOT NULL,
    [full_name] varchar(80) NULL,
    [strava_id] bigint NULL,
    [tp_id] int NULL,
    [pcs_id] int NULL,
    [uci_id] bigint NULL,
    [date_of_birth] date NULL,
    [nation] varchar(80) NULL,
    [pcs_weight] float NULL,
    [pcs_height] float NULL,
    [pcs_link] varchar(200) NULL,
    [strava_link] varchar(200) NULL,
    [cyclist_name_pcs] varchar(80) NULL,
    [rw] float NULL,
    [cyclist_class] varchar(10) NULL,
    [description] varchar(80) NULL,
    [email] varchar(80) NULL,
    [mobile] varchar(80) NULL,
    [coach_id] int NULL,
    [cyclist_label] varchar(80) NULL,
    [image_tag] varchar(20) NULL,
    CONSTRAINT PK_test_cyclists PRIMARY KEY ([cyclist_id])
);

IF OBJECT_ID(N'dbo.teams', N'U') IS NULL
CREATE TABLE dbo.teams (
    [team_id] int IDENTITY(1,1) NOT NULL,
    [team_pcs_id] int NULL,
    [team_name] varchar(80) NULL,
    [season] int NULL,
    [team_class] varchar(10) NULL,
    [team_oldest_pcs_link] varchar(200) NULL,
    [pcs_link] varchar(200) NULL,
    CONSTRAINT PK_test_teams PRIMARY KEY ([team_id])
);

IF OBJECT_ID(N'dbo.cyclists_teams', N'U') IS NULL
CREATE TABLE dbo.cyclists_teams (
    [cyclist_id] int NOT NULL,
    [season] int NOT NULL,
    [team_id] int NOT NULL,
    [cyclist_status] varchar(10) NOT NULL,
    [start_date] date NULL,
    [stop_date] date NULL,
    CONSTRAINT PK_test_cyclists_teams PRIMARY KEY ([cyclist_id], [season], [team_id], [cyclist_status])
);

IF OBJECT_ID(N'dbo.workouts', N'U') IS NULL
CREATE TABLE dbo.workouts (
    [workout_id] int IDENTITY(1,1) NOT NULL,
    [workout_tp_id] bigint NULL,
    [cyclist_id] int NULL,
    [workout_strava_id] bigint NULL,
    [tags] varchar(100) NULL,
    [workout_datetime] datetime NULL,
    [workout_week] int NULL,
    [workout_month] int NULL,
    [workout_title] varchar(500) NULL,
    [workout_city_start] varchar(270) NULL,
    [cyclist_mass] float NULL,
    [elevation_gain] float NULL,
    [elevation_loss] float NULL,
    [elevation_average] float NULL,
    [elevation_maximum] float NULL,
    [elevation_minimum] float NULL,
    [temp_avg] float NULL,
    [temp_min] float NULL,
    [temp_max] float NULL,
    [total_time] float NULL,
    [distance] float NULL,
    [energy] float NULL,
    [calories] int NULL,
    [IF] float NULL,
    [tss_actual] float NULL,
    [tss_calculation_method] varchar(10) NULL,
    [_1000_to_1500_m] float NULL,
    [_1500_to_2000_m] float NULL,
    [_2000_to_2500_m] float NULL,
    [_2500_to_3000_m] float NULL,
    [_3000_to_3500_m] float NULL,
    [intensity] float NULL,
    [training_load] int NULL,
    [relative_effort] int NULL,
    [hidden] bit NULL,
    [locked] bit NULL,
    [stage_id] int NULL,
    [workout_location] varchar(432) NULL,
    [last_modified_date] datetime NULL,
    [workout_type] varchar(10) NULL,
    [start_time] time NULL,
    [start_time_planned] datetime NULL,
    [completed] int NULL,
    [distance_planned] float NULL,
    [distance_customized] float NULL,
    [total_time_planned] float NULL,
    [calories_planned] int NULL,
    [TSS_planned] float NULL,
    [IF_planned] float NULL,
    [energy_planned] float NULL,
    [elevation_gain_planned] float NULL,
    [torque_average] float NULL,
    [torque_maximum] float NULL,
    [tp_link] varchar(200) NULL,
    CONSTRAINT PK_test_workouts PRIMARY KEY ([workout_id])
);

IF OBJECT_ID(N'dbo.workouts_powers', N'U') IS NULL
CREATE TABLE dbo.workouts_powers (
    [workout_id] int NOT NULL,
    [power_maximum] float NULL,
    [power_average] float NULL,
    [normalized_power] float NULL,
    [power_5_seconds] float NULL,
    [power_10_seconds] float NULL,
    [power_12_seconds] float NULL,
    [power_20_seconds] float NULL,
    [power_30_seconds] float NULL,
    [power_1_minute] float NULL,
    [power_2_minutes] float NULL,
    [power_5_minutes] float NULL,
    [power_6_minutes] float NULL,
    [power_10_minutes] float NULL,
    [power_12_minutes] float NULL,
    [power_20_minutes] float NULL,
    [power_30_minutes] float NULL,
    [power_1_hour] float NULL,
    [power_90_minutes] float NULL,
    [power_3_hours] float NULL,
    [power_zone_1] float NULL,
    [power_zone_2] float NULL,
    [power_zone_3] float NULL,
    [power_zone_4] float NULL,
    [power_zone_5] float NULL,
    [power_zone_6] float NULL,
    [power_zone_1_min] float NULL,
    [power_zone_2_min] float NULL,
    [power_zone_3_min] float NULL,
    [power_zone_4_min] float NULL,
    [power_zone_5_min] float NULL,
    [power_zone_6_min] float NULL,
    [power_zone_1_max] float NULL,
    [power_zone_2_max] float NULL,
    [power_zone_3_max] float NULL,
    [power_zone_4_max] float NULL,
    [power_zone_5_max] float NULL,
    [power_zone_6_max] float NULL,
    [power_zone_maximum] float NULL,
    [power_zone_resting] float NULL,
    [power_zone_threshold] float NULL,
    CONSTRAINT PK_test_workouts_powers PRIMARY KEY ([workout_id])
);

IF OBJECT_ID(N'dbo.workouts_hrs', N'U') IS NULL
CREATE TABLE dbo.workouts_hrs (
    [workout_id] int NOT NULL,
    [hr_maximum] int NULL,
    [hr_minimum] int NULL,
    [hr_average] float NULL,
    [hr_5_seconds] int NULL,
    [hr_10_seconds] int NULL,
    [hr_12_seconds] int NULL,
    [hr_20_seconds] int NULL,
    [hr_30_seconds] int NULL,
    [hr_1_minute] int NULL,
    [hr_2_minutes] int NULL,
    [hr_5_minutes] int NULL,
    [hr_6_minutes] int NULL,
    [hr_10_minutes] int NULL,
    [hr_12_minutes] int NULL,
    [hr_20_minutes] int NULL,
    [hr_30_minutes] int NULL,
    [hr_1_hour] int NULL,
    [hr_90_minutes] int NULL,
    [hr_3_hours] int NULL,
    [hr_zone_1] float NULL,
    [hr_zone_2] float NULL,
    [hr_zone_3] float NULL,
    [hr_zone_4] float NULL,
    [hr_zone_5] float NULL,
    [hr_zone_1_min] int NULL,
    [hr_zone_2_min] int NULL,
    [hr_zone_3_min] int NULL,
    [hr_zone_4_min] int NULL,
    [hr_zone_5_min] int NULL,
    [hr_zone_1_max] int NULL,
    [hr_zone_2_max] int NULL,
    [hr_zone_3_max] int NULL,
    [hr_zone_4_max] int NULL,
    [hr_zone_5_max] int NULL,
    [hr_zone_maximum] float NULL,
    [hr_zone_resting] float NULL,
    [hr_zone_threshold] float NULL,
    CONSTRAINT PK_test_workouts_hrs PRIMARY KEY ([workout_id])
);

IF OBJECT_ID(N'dbo.workouts_speeds', N'U') IS NULL
CREATE TABLE dbo.workouts_speeds (
    [workout_id] int NOT NULL,
    [speed_maximum] float NULL,
    [speed_average] float NULL,
    [speed_planned] float NULL,
    [normalized_speed] float NULL,
    [speed_5_seconds] float NULL,
    [speed_10_seconds] float NULL,
    [speed_12_seconds] float NULL,
    [speed_20_seconds] float NULL,
    [speed_30_seconds] float NULL,
    [speed_1_minute] float NULL,
    [speed_2_minutes] float NULL,
    [speed_5_minutes] float NULL,
    [speed_6_minutes] float NULL,
    [speed_10_minutes] float NULL,
    [speed_12_minutes] float NULL,
    [speed_20_minutes] float NULL,
    [speed_30_minutes] float NULL,
    [speed_1_hour] float NULL,
    [speed_90_minutes] float NULL,
    [speed_3_hours] float NULL,
    [speed_zone_1] float NULL,
    [speed_zone_2] float NULL,
    [speed_zone_3] float NULL,
    [speed_zone_4] float NULL,
    [speed_zone_5] float NULL,
    [speed_zone_6] float NULL,
    [speed_zone_7] float NULL,
    [speed_zone_1_min] float NULL,
    [speed_zone_2_min] float NULL,
    [speed_zone_3_min] float NULL,
    [speed_zone_4_min] float NULL,
    [speed_zone_5_min] float NULL,
    [speed_zone_6_min] float NULL,
    [speed_zone_7_min] float NULL,
    [speed_zone_1_max] float NULL,
    [speed_zone_2_max] float NULL,
    [speed_zone_3_max] float NULL,
    [speed_zone_4_max] float NULL,
    [speed_zone_5_max] float NULL,
    [speed_zone_6_max] float NULL,
    [speed_zone_7_max] float NULL,
    [speed_zone_maximum] float NULL,
    [speed_zone_resting] float NULL,
    [speed_zone_threshold] float NULL,
    CONSTRAINT PK_test_workouts_speeds PRIMARY KEY ([workout_id])
);

IF OBJECT_ID(N'dbo.workouts_cadences', N'U') IS NULL
CREATE TABLE dbo.workouts_cadences (
    [workout_id] int NOT NULL,
    [cadence_average] int NULL,
    [cadence_maximum] int NULL,
    [cadence_5_seconds] int NULL,
    [cadence_10_seconds] int NULL,
    [cadence_12_seconds] int NULL,
    [cadence_20_seconds] int NULL,
    [cadence_30_seconds] int NULL,
    [cadence_1_minute] int NULL,
    [cadence_2_minutes] int NULL,
    [cadence_5_minutes] int NULL,
    [cadence_6_minutes] int NULL,
    [cadence_10_minutes] int NULL,
    [cadence_12_minutes] int NULL,
    [cadence_20_minutes] int NULL,
    [cadence_30_minutes] int NULL,
    [cadence_1_hour] int NULL,
    [cadence_90_minutes] int NULL,
    [cadence_3_hours] int NULL,
    CONSTRAINT PK_test_workouts_cadences PRIMARY KEY ([workout_id])
);

IF OBJECT_ID(N'dbo.workout_details', N'U') IS NULL
CREATE TABLE dbo.workout_details (
    [w_id] int NOT NULL,
    [mil_s_offset] bigint NOT NULL,
    [cadence] float NULL,
    [distance] float NULL,
    [elevation] float NULL,
    [position_lat] float NULL,
    [position_long] float NULL,
    [heart_rate] float NULL,
    [power] float NULL,
    [speed] float NULL,
    [temperature] float NULL,
    [power_balance] float NULL,
    [power_left] float NULL,
    [power_right] float NULL,
    CONSTRAINT PK_test_workout_details PRIMARY KEY ([w_id], [mil_s_offset])
);

IF OBJECT_ID(N'dbo.metrics', N'U') IS NULL
CREATE TABLE dbo.metrics (
    [athlete_id] int NOT NULL,
    [date_time] datetime NOT NULL,
    [time_zone_id] varchar(100) NULL,
    [upload_client] varchar(100) NULL,
    [appetite] varchar(300) NULL,
    [blood_glucose] int NULL,
    [BMI] float NULL,
    [BMR] float NULL,
    [diastolic] int NULL,
    [Fatigue] varchar(20) NULL,
    [HRV] float NULL,
    [hydration_level] varchar(20) NULL,
    [injury] varchar(20) NULL,
    [insulin_units] float NULL,
    [insulin_type] varchar(300) NULL,
    [menstruation] varchar(20) NULL,
    [mood] varchar(20) NULL,
    [motivation] varchar(20) NULL,
    [muscle_mass] float NULL,
    [notes] varchar(1000) NULL,
    [number_times_woken] int NULL,
    [overall_feeling] varchar(20) NULL,
    [percen_fat] float NULL,
    [pulse] int NULL,
    [restwise_score] varchar(20) NULL,
    [RMR] float NULL,
    [sickness] varchar(20) NULL,
    [skin_fold] float NULL,
    [sleep_elevation_in_meters] float NULL,
    [sleep_hours] float NULL,
    [sleep_quality] varchar(20) NULL,
    [soreness] varchar(20) NULL,
    [SPO2] float NULL,
    [steps] int NULL,
    [stress] varchar(20) NULL,
    [systolic] int NULL,
    [time_in_deep_sleep] float NULL,
    [time_in_light_sleep] float NULL,
    [time_in_rem_sleep] float NULL,
    [total_time_awake] float NULL,
    [urine_color] varchar(20) NULL,
    [water_consumption] float NULL,
    [water_percent] float NULL,
    [weight_in_kilograms] float NULL,
    [yesterdays_training] varchar(50) NULL,
    CONSTRAINT PK_test_metrics PRIMARY KEY ([athlete_id], [date_time])
);

-- The old website's accounts and saved items (columns as in NewVelodromeDatabase, 2026-12-24).
-- The unique key on email is unnamed on purpose: in the real database its name is generated.
IF OBJECT_ID(N'dbo.users', N'U') IS NULL
CREATE TABLE dbo.users (
    [id] int IDENTITY(1,1) NOT NULL,
    [username] varchar(80) NULL,
    [email] varchar(40) NOT NULL UNIQUE,
    [password] varchar(200) NOT NULL,
    [created_on] datetime NULL,
    [role] varchar(200) NOT NULL,
    CONSTRAINT PK_test_users PRIMARY KEY ([id])
);

IF OBJECT_ID(N'dbo.charts', N'U') IS NULL
CREATE TABLE dbo.charts (
    [id] int IDENTITY(1,1) NOT NULL,
    [user_id] int NOT NULL REFERENCES dbo.users ([id]),
    [graph_raw] text NULL,
    CONSTRAINT PK_test_charts PRIMARY KEY ([id])
);

IF OBJECT_ID(N'dbo.views', N'U') IS NULL
CREATE TABLE dbo.views (
    [id] int IDENTITY(1,1) NOT NULL,
    [user_id] int NOT NULL REFERENCES dbo.users ([id]),
    [view_raw] text NULL,
    CONSTRAINT PK_test_views PRIMARY KEY ([id])
);

IF OBJECT_ID(N'dbo.pinned_cyclists', N'U') IS NULL
CREATE TABLE dbo.pinned_cyclists (
    [id] int IDENTITY(1,1) NOT NULL,
    [user_id] int NOT NULL REFERENCES dbo.users ([id]),
    [pinned_ids] text NULL,
    CONSTRAINT PK_test_pinned_cyclists PRIMARY KEY ([id])
);

-- The team's daily questionnaire (columns as in NewVelodromeDatabase, 2026-12-24).
IF OBJECT_ID(N'dbo.gs_rider_responses', N'U') IS NULL
CREATE TABLE dbo.gs_rider_responses (
    [rider_name] varchar(100) NOT NULL,
    [team] varchar(50) NULL,
    [date_] date NOT NULL,
    [sleep_fall_asleep] varchar(20) NULL,
    [sleep_wake_up] varchar(20) NULL,
    [sleep_hours] float NULL,
    [sleep_quality] float NULL,
    [fatigue_sleep_more] float NULL,
    [fatigue_activity_desire] float NULL,
    [fatigue_level_today] float NULL,
    [mood_feeling] float NULL,
    [mood_train_satisfaction] float NULL,
    [stress_level] float NULL,
    [travel_hours] int NULL,
    CONSTRAINT PK_test_gs_rider_responses PRIMARY KEY ([rider_name], [date_])
);
