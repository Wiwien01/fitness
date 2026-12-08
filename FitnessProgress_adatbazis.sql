CREATE DATABASE IF NOT EXISTS fitnessprogress CHARACTER SET utf8mb4 COLLATE utf8mb4_hungarian_ci;
USE fitnessprogress;

CREATE TABLE users (
 id INT AUTO_INCREMENT PRIMARY KEY,
 username VARCHAR(50) NOT NULL UNIQUE,
 email VARCHAR(120) NOT NULL UNIQUE,
 password_hash VARCHAR(255) NOT NULL,
 goal VARCHAR(100),
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE workouts (
 id INT AUTO_INCREMENT PRIMARY KEY,
 user_id INT NOT NULL,
 workout_name VARCHAR(100) NOT NULL,
 workout_date DATE NOT NULL,
 duration_minutes INT NOT NULL DEFAULT 0,
 notes TEXT,
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE food_entries (
 id INT AUTO_INCREMENT PRIMARY KEY,
 user_id INT NOT NULL,
 food_name VARCHAR(120) NOT NULL,
 entry_date DATE NOT NULL,
 calories INT NOT NULL DEFAULT 0,
 protein_g DECIMAL(7,2) NOT NULL DEFAULT 0,
 carbs_g DECIMAL(7,2) NOT NULL DEFAULT 0,
 fat_g DECIMAL(7,2) NOT NULL DEFAULT 0,
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE water_entries (
 id INT AUTO_INCREMENT PRIMARY KEY,
 user_id INT NOT NULL,
 entry_date DATE NOT NULL,
 amount_ml INT NOT NULL,
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE groups_table (
 id INT AUTO_INCREMENT PRIMARY KEY,
 group_name VARCHAR(100) NOT NULL,
 description TEXT
);

CREATE TABLE group_members (
 group_id INT NOT NULL,
 user_id INT NOT NULL,
 joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY (group_id, user_id),
 FOREIGN KEY (group_id) REFERENCES groups_table(id) ON DELETE CASCADE,
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

INSERT INTO users (username,email,password_hash,goal) VALUES
('demo_user','demo@example.com','DEMO_HASH_REPLACE_WITH_REAL_HASH','allokepesseg'),
('test_user','test@example.com','DEMO_HASH_REPLACE_WITH_REAL_HASH','izomerosites');

INSERT INTO workouts (user_id,workout_name,workout_date,duration_minutes,notes) VALUES
(1,'Also test','2026-12-01',50,'Minta edzes'),
(1,'Felso test','2026-12-03',45,'Minta edzes'),
(2,'Teljes test','2026-12-04',60,'Minta edzes');

INSERT INTO food_entries (user_id,food_name,entry_date,calories,protein_g,carbs_g,fat_g) VALUES
(1,'Reggeli','2026-12-01',420,25,45,12),
(1,'Ebed','2026-12-01',650,40,70,18),
(2,'Vacsora','2026-12-04',530,32,48,20);

INSERT INTO water_entries (user_id,entry_date,amount_ml) VALUES
(1,'2026-12-01',500),(1,'2026-12-01',300),(2,'2026-12-04',600);

INSERT INTO groups_table (group_name,description) VALUES
('Kezdo edzok','Minta kozossegi csoport');

INSERT INTO group_members (group_id,user_id) VALUES (1,1),(1,2);
