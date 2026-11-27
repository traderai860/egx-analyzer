# محلل البورصة المصرية (موقع + بوت تليجرام)
البيانات من TradingView (غير رسمي)، وتحليل الأسهم بالـ AI من Google Gemini (تحليل أسهم فقط، مفيش شات).

## تشغيل على جهازك
1. نزّل Python 3.10 أو أحدث من python.org (علّم على Add to PATH وقت التثبيت).
2. فك ضغط الملف.
3. خد مفتاح Gemini مجاني من https://aistudio.google.com/apikey
4. انسخ `.env.example` باسم `.env` وحط المفتاح بعد `GEMINI_API_KEY=`
5. ويندوز: دوس مرتين على `run.bat`. ماك/لينكس: `./run.sh` (أول مرة بينزّل المكتبات).
6. افتح http://localhost:8000 واكتب رمز سهم زي COMI، أو دوس "مسح".

## البوت (اختياري)
حط `TELEGRAM_BOT_TOKEN` في `.env` وبعدين: `python bot.py`

## لينك عام (استضافة)
ارفع المجلد على GitHub، وفي Render.com اختار New > Blueprint، وحط `GEMINI_API_KEY`.
الخطة المجانية بتنام لما محدش يستخدمها، وملف المشتركين مبيتحفظش عليها.

## تغيير مزوّد الـ AI
`AI_PROVIDER=groq` مع `GROQ_API_KEY` (ولازم `pip install groq`).
