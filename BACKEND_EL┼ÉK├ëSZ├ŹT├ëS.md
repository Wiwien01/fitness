# FitnessProgress – frontend bővítések és backend-előkészítés

## Elkészült a felületen
- Az edzéslejátszó minden gyakorlatánál megjelent a **Gyakorlat bemutató / tutorial** gomb. A gomb az adott gyakorlat nevére keres rá a YouTube-on, így azonnal megnyitható a videós bemutató.
- A csoportoldalon megjelent a **Közös edzés** panel. Indításkor létrejön egy csoporthoz kötött közös alkalom (azonosító, indító, terv, kezdési idő, résztvevők), a tagok pedig csatlakozhatnak.
- Megjelent a **Tagok aktivitásnaplója**, amely a csoport látható tagjainak edzéseit és étkezési naplóbejegyzéseit listázza. A privát profilú tagok adatait nem jeleníti meg.
- A korábbi ranglista, aktivitásfolyam, csoportüzenőfal és meghívókódos csoportkezelés megmaradt.

## Fontos jelenlegi korlát
Ez továbbra is frontend-prototípus. Az adatok a meglévő `localStorage` tárolóban vannak, ezért a csoporttagok adatai csak ugyanabban a böngészőprofilban / eszközön oszthatók meg. Másik eszközön vagy valódi felhasználók között a közös alkalom és a napló nem szinkronizálódik. Nincs szerver, adatbázis, valósidejű frissítés vagy hitelesített jogosultságkezelés.

## Javasolt backend-adatmodell
- `users`: `id`, `name`, `email`, `profile_visibility`
- `groups`: `id`, `name`, `description`, `plan_id`, `invite_code`, `created_by`
- `group_members`: `group_id`, `user_id`, `role`, `joined_at`
- `workout_sessions`: `id`, `group_id`, `plan_id`, `host_user_id`, `status`, `started_at`, `ended_at`
- `workout_session_participants`: `session_id`, `user_id`, `joined_at`, `status`
- `workout_logs`: `id`, `user_id`, `plan_id`, `exercise_name`, `sets`, `reps`, `weight`, `duration`, `completed_at`
- `meal_logs`: `id`, `user_id`, `food_name`, `calories`, `protein`, `carbs`, `fat`, `meal_type`, `logged_at`
- `activity_events`: `id`, `group_id`, `user_id`, `event_type`, `payload_json`, `created_at`
- `group_messages`: `id`, `group_id`, `user_id`, `message`, `created_at`

## Javasolt API-végpontok
- `GET/POST /api/groups`, `POST /api/groups/:id/join`, `POST /api/groups/:id/leave`
- `GET /api/groups/:id/members`, `GET /api/groups/:id/activity`
- `POST /api/groups/:id/sessions`, `POST /api/sessions/:id/join`, `POST /api/sessions/:id/finish`
- `GET/POST /api/workouts`, `GET/POST /api/meals`
- `GET/POST /api/groups/:id/messages`

A mostani UI már elkülönített csoportos funkciókkal rendelkezik, a következő lépésben a `FitShared` localStorage műveleteit lehet API-hívásokra cserélni. Valósidejű közös edzéshez WebSocket vagy hasonló eseménycsatorna ajánlott.
