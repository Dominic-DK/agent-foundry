# agent-foundry

원하는 작업을 말로 던지면 에이전트들을 역할별로 나누고, 기존 스킬·에이전트 모듈을 재사용하거나 규격에 맞게 생성한 뒤, 스폰 전 설계 결함을 점검하고 실제로 `llm-assemble`을 통해 멀티모델 격리 스폰과 교차 검증까지 실행하는 도구입니다. Python 3.9+ 표준 라이브러리만 사용합니다.

## 빠른 시작

```bash
# 1) 자연어 의도로 에이전트 팀 분리안 만들고 터미널 구조도 보기
python3 -m agent_foundry plan "계산기 모듈과 단위 테스트를 분리 구현하고 교차 리뷰해줘" \
  --workspace /path/to/repo --offline --owned calc.py --owned test_calc.py

# 2) 스폰 전 agent-doctor 사전 검문 (경로 충돌·자가 비평·계약 누락 차단)
python3 -m agent_foundry check examples/broken_overlap_plan.json

# 3) 실제 멀티모델 격리 스폰 + 타 패밀리 교차 비평 + 게이트 통과까지 원샷 실행
python3 -m agent_foundry run "calc.py와 test_calc.py를 구현하고 검증해줘" \
  --workspace /path/to/repo --offline-plan --owned calc.py

# 4) 현재 폴더의 에이전트·스킬 모듈 현황과 건강 상태 확인
python3 -m agent_foundry status --workspace /path/to/repo
```
