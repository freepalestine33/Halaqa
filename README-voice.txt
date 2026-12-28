ضع هذه الملفات في جذر المستودع (tests داخل مجلد tests) ثم شغّل: python3 build.py
- recite.js : محرك التتبع (يُضمَّن داخل index.html عند البناء)
- template.html / build.py : واجهة التسميع في «قراءة برواية ورش» + تضمين المحرك
- tests/recite-sim.js : محاكاة (node tests/recite-sim.js 0.25 55 77 1 112 36)
- tests/repeat-test.js : اختبار تكرار الآيات (node tests/repeat-test.js 55)
