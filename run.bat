@echo off
if not exist .env copy .env.example .env
python -m venv .venv
call .venv\Scripts\activate
pip install -q -r requirements.txt
if not exist logs mkdir logs
echo Open http://localhost:8000
uvicorn web:app --host 0.0.0.0 --port 8000
