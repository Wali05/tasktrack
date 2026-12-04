#!/bin/bash
# Manual API verification: two users, ownership, timer, summary.
B=${B:-http://localhost:5173/api}; J=application/json; O="Origin: http://localhost:5173"
r=$RANDOM; A=/tmp/ja$r; Bj=/tmp/jb$r
c(){ curl -s -H "$O" -H "Content-Type: $J" "$@"; }
code(){ curl -s -o /dev/null -w '%{http_code}' -H "$O" -H "Content-Type: $J" "$@"; }
c -c $A -d "{\"email\":\"a$r@t.dev\",\"name\":\"A\",\"password\":\"pass12345\"}" $B/auth/signup >/dev/null
c -c $Bj -d "{\"email\":\"b$r@t.dev\",\"name\":\"B\",\"password\":\"pass12345\"}" $B/auth/signup >/dev/null
echo "suggest: $(c -b $A -d '{"naturalLanguageInput":"follow up with designer"}' $B/tasks/suggest)"
T=$(c -b $A -d '{"naturalLanguageInput":"follow up with designer about wireframes"}' $B/tasks | python3 -c 'import json,sys;d=json.load(sys.stdin);print((d.get("task") or d)["id"])')
T2=$(c -b $A -d '{"naturalLanguageInput":"write release notes"}' $B/tasks | python3 -c 'import json,sys;d=json.load(sys.stdin);print((d.get("task") or d)["id"])')
echo "A task $T"
echo "unauth list: $(code $B/tasks)"
echo "start: $(code -b $A -X POST $B/tasks/$T/timer/start)"
echo "double start same task: $(code -b $A -X POST $B/tasks/$T/timer/start)"
echo "start other task while running: $(code -b $A -X POST $B/tasks/$T2/timer/start)"
echo "B current timer (should be none): $(c -b $Bj $B/timer/current)"
echo "B GET A task: $(code -b $Bj $B/tasks/$T)  PATCH: $(code -b $Bj -X PATCH -d '{"title":"pwn"}' $B/tasks/$T)  DELETE: $(code -b $Bj -X DELETE $B/tasks/$T)"
echo "B stop A timer: $(code -b $Bj -X POST $B/tasks/$T/timer/stop)  B list A logs: $(code -b $Bj $B/tasks/$T/time-logs)"
echo "bad uuid: $(code -b $A $B/tasks/not-a-uuid)"
echo "start with body timestamps: $(code -b $A -X POST -d '{"startTime":"2020-01-01T00:00:00Z"}' $B/tasks/$T2/timer/start)"
sleep 3
echo "stop: $(c -b $A -X POST $B/tasks/$T/timer/stop)"
L=$(c -b $A $B/tasks/$T/time-logs | python3 -c 'import json,sys;d=json.load(sys.stdin);l=d.get("timeLogs") or d.get("logs") or d.get("items") or d;print(l[0]["id"])')
echo "B PATCH A log: $(code -b $Bj -X PATCH -d '{"endTime":"2026-12-04T00:00:00Z"}' $B/time-logs/$L) B DELETE A log: $(code -b $Bj -X DELETE $B/time-logs/$L)"
echo "A edit negative: $(c -b $A -X PATCH -d '{"startTime":"2026-12-04T05:00:00Z","endTime":"2026-12-04T04:00:00Z"}' $B/time-logs/$L)"
echo "A edit 30h: $(code -b $A -X PATCH -d '{"startTime":"2026-12-02T00:00:00Z","endTime":"2026-12-03T06:00:00Z"}' $B/time-logs/$L)"
echo "A edit future: $(code -b $A -X PATCH -d '{"startTime":"2026-12-04T00:00:00Z","endTime":"2030-01-01T00:00:00Z"}' $B/time-logs/$L)"
echo "unknown field: $(code -b $A -X PATCH -d '{"title":"x","userId":"00000000-0000-0000-0000-000000000000"}' $B/tasks/$T)"
echo "complete: $(code -b $A -X PATCH -d '{"status":"COMPLETED"}' $B/tasks/$T)"
echo "daily A: $(c -b $A "$B/summary/daily?timezone=Asia/Kolkata")"
echo "daily B: $(c -b $Bj "$B/summary/daily?timezone=Asia/Kolkata")"
echo "bad tz: $(code -b $A "$B/summary/daily?timezone=Mars/Base")"
echo "weekly A: $(c -b $A "$B/summary/weekly?timezone=Asia/Calcutta" | head -c 400)"
echo "B list tasks: $(c -b $Bj $B/tasks)"
c -b $A -X POST $B/auth/logout >/dev/null; echo "A after logout list: $(code -b $A $B/tasks)"
