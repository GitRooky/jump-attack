#!/usr/bin/env bash
# Walks the whole API against a running server: sign up, sign in, teams, upload, read back, permissions.
#
#   cd server && npm start                    # in one window
#   bash scripts/smoke.sh                     # in another; PORT=9000 bash scripts/smoke.sh for another port
#
# It only uses curl + node (already needed by the server) and creates throwaway accounts with a timestamp in the
# address, so it is safe to run repeatedly against the same database.
set -u

BASE=${BASE:-http://127.0.0.1:${PORT:-8787}/api/v1}
TMP=$(mktemp -d)
STAMP=$(date +%s)
COACH_EMAIL="coach-$STAMP@test.local"
ATHLETE_EMAIL="athlete-$STAMP@test.local"
PASSWORD="secret123"

fails=0
ok() { printf '  ok    %s\n' "$1"; }
bad() {
  printf '  FAIL  %s\n        %s\n' "$1" "$2"
  fails=$((fails + 1))
}

# call METHOD PATH [TOKEN] [JSON BODY] -> sets STATUS and BODY
call() {
  local method=$1 path=$2 token=${3:-} body=${4:-}
  local args=(-s -o "$TMP/body" -w '%{http_code}' -X "$method" "$BASE$path")
  if [[ -n $token ]]; then args+=(-H "authorization: Bearer $token"); fi
  if [[ -n $body ]]; then args+=(-H 'content-type: application/json' -d "$body"); fi
  STATUS=$(curl "${args[@]}")
  BODY=$(cat "$TMP/body")
}
# field devices.length / account.id / inviteCode — reads BODY
field() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let v=JSON.parse(s);for(const k of process.argv[1].split("."))v=v?.[k];console.log(typeof v==="object"?JSON.stringify(v):String(v))})' "$1" <"$TMP/body"; }
expect() { [[ $STATUS == "$2" ]] && ok "$1 (HTTP $STATUS)" || bad "$1 — wanted HTTP $2" "got HTTP $STATUS $BODY"; }
has() { case $BODY in *"$2"*) ok "$1" ;; *) bad "$1 — response lacked $2" "$BODY" ;; esac; }

echo "server: $BASE"

echo "1. health"
call GET /health
expect "server answers" 200
has "it says it is jump-attack" 'jump-attack'

echo "2. registration"
call POST /auth/register "" "{\"email\":\"$COACH_EMAIL\",\"name\":\"Coach\",\"password\":\"$PASSWORD\",\"device\":\"smoke-coach\"}"
expect "coach registers" 200
COACH=$(field token)
COACH_ID=$(field account.id)
call POST /auth/register "" "{\"email\":\"$ATHLETE_EMAIL\",\"name\":\"Athlete\",\"password\":\"$PASSWORD\",\"device\":\"smoke-phone\"}"
expect "athlete registers" 200
ATHLETE=$(field token)
ATHLETE_ID=$(field account.id)
has "new account has no teams yet" '"teams":[]'

echo "3. team + invite code"
call POST /teams "$COACH" '{"name":"Smoke Squad"}'
expect "coach creates a team" 200
TEAM_ID=$(field id)
CODE=$(field inviteCode)
[[ -n $CODE ]] && ok "invite code handed to the coach ($CODE)" || bad "invite code handed to the coach" "$BODY"

echo "4. athlete joins with the code"
call POST /teams/join "$ATHLETE" "{\"code\":\"$CODE\"}"
expect "athlete joins" 200
has "athlete is a member as athlete" '"role":"athlete"'
has "the invite code is not shown to athletes" '"inviteCode":null'

echo "5. before any sync"
call GET /athletes "$COACH"
expect "coach lists athletes" 200
has "the athlete is listed" "\"accountId\":\"$ATHLETE_ID\""
call GET "/athletes/$ATHLETE_ID/backup" "$COACH"
expect "coach cannot read a snapshot that does not exist yet" 404

echo "6. athlete uploads a snapshot"
call POST /backups "$ATHLETE" '{"date":"2027-01-01","hash":"hash-1","schemaVersion":9,"device":"smoke-phone","data":{"trials":[1,2,3],"note":"from the phone"}}'
expect "first upload needs no expectedHash" 200
HASH1=$(field hash)

echo "7. the athlete reads it back"
call GET /backups/latest "$ATHLETE"
expect "latest hash" 200
has "the stored hash matches" "\"hash\":\"$HASH1\""
call GET /backups/latest/data "$ATHLETE"
expect "latest data" 200
has "the payload came back intact" '"trials":[1,2,3]'

echo "8. the coach reads the athlete's snapshot"
call GET "/athletes/$ATHLETE_ID/backup" "$COACH"
expect "coach reads through team membership" 200
has "the coach sees the athlete's payload" '"note":"from the phone"'

echo "9. a stale upload is refused instead of overwriting"
call POST /backups "$ATHLETE" '{"date":"2027-01-01","hash":"hash-2","schemaVersion":9,"device":"smoke-ipad","data":{"x":1},"expectedHash":"not-what-the-cloud-has"}'
expect "wrong expectedHash" 409
has "409 names the conflict" 'hash_conflict'
has "409 hands back latestHash so the app can compare" "\"latestHash\":\"$HASH1\""

echo "10. the same upload with the right expectedHash"
call POST /backups "$ATHLETE" "{\"date\":\"2027-01-01\",\"hash\":\"hash-2\",\"schemaVersion\":9,\"device\":\"smoke-ipad\",\"data\":{\"x\":1},\"expectedHash\":\"$HASH1\"}"
expect "matching expectedHash" 200
has "the new snapshot is stored" '"hash":"hash-2"'

echo "11. another account may not read the athlete"
call POST /auth/register "" "{\"email\":\"stranger-$STAMP@test.local\",\"password\":\"$PASSWORD\"}"
expect "a stranger registers" 200
STRANGER=$(field token)
call GET "/athletes/$ATHLETE_ID/backup" "$STRANGER"
expect "stranger is refused" 403
has "403 says why" 'you do not coach that athlete'

echo "12. the athlete leaves the team"
call DELETE "/teams/$TEAM_ID/membership" "$ATHLETE"
expect "athlete leaves" 200
call GET "/athletes/$ATHLETE_ID/backup" "$COACH"
expect "the coach's access is gone" 403

echo "13. sign-in"
call POST /auth/login "" "{\"email\":\"$COACH_EMAIL\",\"password\":\"wrong-password\"}"
expect "wrong password" 401
has "401 says bad_credentials" 'bad_credentials'
call POST /auth/login "" "{\"email\":\"$ATHLETE_EMAIL\",\"password\":\"$PASSWORD\",\"device\":\"smoke-web\"}"
expect "correct password" 200
SECOND=$(field token)
[[ $(field devices.length) == 2 ]] && ok "both signed-in devices are listed" || bad "both signed-in devices are listed" "$BODY"

echo "14. sign-out ends one device only"
call POST /auth/logout "$SECOND" '{}'
expect "logout" 200
call GET /me "$SECOND"
expect "the token that signed out stops working" 401
call GET /me "$ATHLETE"
expect "the other device stays signed in" 200

rm -rf "$TMP"
echo
if [[ $fails == 0 ]]; then
  echo "all checks passed"
else
  echo "$fails check(s) failed"
fi
exit $((fails > 0))
