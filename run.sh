#!/bin/sh
# تشغيل محلي: ./run.sh  (لازم Python 3.10+)
[ -f .env ] || cp .env.example .env
python3 -m venv .venv 2>/dev/null; . .venv/bin/activate
pip install -q -r requirements.txt
mkdir -p logs
echo "افتح http://localhost:8000"
uvicorn web:app --host 0.0.0.0 --port 8000
