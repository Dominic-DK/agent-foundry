# 에이전트 수리 전후 비교 및 성능·장애 벤치마크 리포트 (2026-12-15)

## 1. 전체 진단 점수 변화 (표본: 로컬 실전 에이전트 14개)

- 종합 점수: 82.2/100 (Tier A) -> 88.0/100 (Tier S) (+5.8점)
- 전체 닥터 경고 수: 6건 -> 4건
- 점수 상승 에이전트 항목: 8 / 14개

| 에이전트 | 저장소 | 경로 | 유형 | Before | After | 변화 |
| --- | --- | --- | --- | --- | --- | --- |
| crew-desk | cc-mods | crew-desk/core.js | loop-agent | 39.0 (D) | 85.0 (A) | +46.0 |
| persona-batch-judge | persona-lightsim | .claude/agents/persona-batch-judge.md | active-subagent | 86.0 (A) | 92.0 (S) | +6.0 |
| persona-batch-judge | persona-lightsim | locales/en/agents/persona-batch-judge.md | active-subagent | 86.0 (A) | 92.0 (S) | +6.0 |
| persona-batch-judge | persona-lightsim | locales/ko/agents/persona-batch-judge.md | active-subagent | 86.0 (A) | 92.0 (S) | +6.0 |
| persona-distiller | persona-lightsim | .claude/agents/persona-distiller.md | active-subagent | 80.0 (A) | 86.0 (A) | +6.0 |
| persona-distiller | persona-lightsim | locales/en/agents/persona-distiller.md | active-subagent | 80.0 (A) | 86.0 (A) | +6.0 |
| persona-distiller | persona-lightsim | locales/ko/agents/persona-distiller.md | active-subagent | 80.0 (A) | 86.0 (A) | +6.0 |
| harnist | harnist | harnist.py | loop-agent | 97.0 (S) | 100.0 (S) | +3.0 |

## 2. crew-desk 런타임 성능 및 장애 주입(Fault Injection) 전후 실측

- 단위 테스트 통과 수: Before 7/7 -> After 13/13
- 장애 주입 시나리오 생존율 (6종): Before 0/6 -> After 6/6
- 스트림 처리량 (7회 반복 중앙값, V8 Node v22.23.4):
  - 5,000줄 청크: Before 2.58ms (1,937,984 lines/sec) -> After 2.57ms (1,945,525 lines/sec)
  - 15,000줄 청크: Before 7.59ms (1,976,285 lines/sec) -> After 7.72ms (1,943,005 lines/sec)

### 장애 주입 6종 상세 비교

| 시나리오 | Before | After |
| --- | --- | --- |
| invalid_schema_rejected | FAIL (invalid config accepted silently) | PASS (rejected: session.name must be a non-empty string) |
| spawn_enoent_no_crash | FAIL (process crashed (rc=1): node:events:497) | PASS (survived ENOENT (status=stopped, errLog=true)) |
| oversized_line_bounded | FAIL (remaining buf=2097152 bytes) | PASS (remaining buf=0 bytes) |
| budget_and_turn_cap | FAIL (stopCalled=0, status=idle) | PASS (stopCalled=1, status=stopped) |
| dry_run_guardrail | FAIL (dry_run ignored and process crashed (rc=1)) | PASS (no child spawned in dry_run mode) |
| structured_trace_observability | FAIL (no traceId/telemetry method) | PASS (traceId=b120b65f-635d-403b-8de7-397e688d29be) |

## 3. 정직한 한계 기록

- crew-desk의 5축(실사용·커밋 이력: file_commits, activity)과 persona-distiller의 spawn_proof는 코드 수정만으로 채워지지 않는 운영 이력 지표이므로 수리 후에도 그대로 유지됩니다.
- 스트림 파싱 속도는 Node v22 V8의 sliced-string 최적화가 이미 빨라 수리 전후 오차 범위 내 동급이며, 스키마 검증·버퍼 상한·비용/턴 가드·트레이스 ID를 모두 추가하고도 처리량 저하가 발생하지 않음을 확인했습니다.
- 회사 저장소와 라이브 운영 중인 macOS LaunchAgents 데몬은 안전을 위해 이번 수리 범위에서 제외했습니다.
