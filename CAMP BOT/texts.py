"""Botdagi BARCHA matnlar shu yerda.

Matnni o'zgartirish uchun faqat shu faylni tahrirlang — boshqa fayllarga tegmang.
{jingalak_qavs} ichidagi so'zlar kod tomonidan to'ldiriladi, ularni o'chirmang.
Matnlar HTML sifatida yuboriladi: <b>qalin</b>, <i>qiya</i>, <code>kod</code> ishlaydi.
"""

# =========================================================================
#  1. ASOSIY EKRAN
# =========================================================================
MAIN = """🏆 <b>UCRAFT SUMMER CAMP | BUXORO 2026</b>

Markaziy Osiyo yoshlari uchun 3 kunlik leadership dasturi - 28–31 Avgust, Buxoro

✨ <b>Grant nimalarni o'z ichiga oladi?</b>

🚆 Transport — borish-kelish xarajatlari
🏨 Yashash — mehmonxona + kuniga 3 mahal ovqat
⚡️ Dastur — barcha treninglar va master-klasslar

🏆 <b>Mukofotlar</b>

🥇 TOP 1–5 — Interviewga chiqadi, ulardan 1 nafari fully funded joyni + 1 nafari partially funded joyni yutadi
🎁 TOP 6–8 — FLEX va UWC grantlari bo'yicha bepul konsultatsiya

📌 <b>Qanday ishtirok etish mumkin?</b>
Ro'yxatdan o'ting va do'stlaringizni taklif qiling — qancha ko'p do'st taklif qilsangiz, shuncha yuqori o'ringa chiqasiz!"""


# =========================================================================
#  2. ISHTIROK ETISH — taklif havolasi ekrani
# =========================================================================
PARTICIPATE = """🚀 <b>UCraft Camp Bukhara'da g'olib bo'ling!</b>

Reyting <b>takliflar soni</b> bo'yicha tuziladi: qancha ko'p do'st taklif qilsangiz, shuncha yuqori turasiz. TOP 8 talikka kirganlar final yo'llanmasi uchun kurashadi.

🔗 <b>Sizning maxsus taklif havolangiz:</b>
{link}

ℹ️ <i>Do'stlaringiz shu havola orqali botga kirib, kanallarga a'zo bo'lishsa — taklif avtomatik, bir necha soniyada hisoblanadi.</i>

⚠️ <i>Soxta hisoblar bilan yig'ilgan takliflar bekor qilinadi. TOP 8 g'oliblari sovrinni olishdan oldin shaxsan tasdiqlanadi.</i>

🏆 <i>Hozirgi o'rningizni ko'rish uchun Liderlar bo'limiga o'ting.</i>"""


# =========================================================================
#  3. PROFIL
# =========================================================================
PROFILE = """<b>Profilim</b>

👤 <b>{name}</b>

🤝 Takliflaringiz — <b>{referrals}</b> ta{pending_line}
📊 Reyting — <b>#{rank}</b> o'rin

🚀 Do'stlarni taklif qiling va reytingda yuqori ko'taring!

🔗 <b>Referal havolangiz:</b>
{link}"""

PROFILE_PENDING_LINE = "\n⏳ Tekshiruvda — yana <b>{count}</b> ta"


# =========================================================================
#  4. PROMO POST (rasm ostidagi matn)
# =========================================================================
PROMO = """🏕 <b>UCRAFT SUMMER CAMP · BUKHARA 2026</b>
Markaziy Osiyo yoshlari uchun 3 kunlik leadership dasturi · 28-31 Avgust

▸ <b>Grant nimani o'z ichiga oladi?</b>
🚌 Transport  ·  🏨 Turar-Joy  ·  🍽 3 mahal ovqat
⚡️ Barcha treninglar, master-klasslar va tadbirlar

🏆 <b>Mukofotlar</b>

🥇 TOP 1–5 — Interviewga chiqadi, ulardan 1 nafari fully funded joyni + 1 nafari partially funded joyni yutadi
🎁 TOP 6–8 — FLEX va UWC grantlari bo'yicha bepul konsultatsiya

🎯 <b>Qanday g'alaba qozonish mumkin?</b>
Bot orqali do'stlaringizni taklif qiling
va reytingda yuqoriga chiqib, eng yaxshi o'rinni egallang!

1️⃣ Botdan shaxsiy havolangizni oling
2️⃣ Do'stlaringizga yuboring — ular a'zo bo'lsa, taklif hisoblanadi
3️⃣ Reytingda TOP 8 ga kiring va g'olib bo'ling 🔥

🔗 <b>Hoziroq ro'yxatdan o'ting:</b>
{link}"""

PROMO_HINT = (
    "👆 Yuqoridagi postni do'stlaringizga, guruhlarga va storyga yuboring.\n"
    "Havola ichida sizning shaxsiy kodingiz bor — kim kirsa, taklif sizga yoziladi."
)

SHARE_TEXT = (
    "🏕 UCraft Summer Camp · Bukhara 2026 — 28-31 Avgust\n"
    "Transport, yashash, 3 mahal ovqat va barcha treninglar BEPUL.\n"
    "Ro'yxatdan o'ting 👇"
)


# =========================================================================
#  5. STATISTIKA
# =========================================================================
STATS = """📊 <b>Statistika</b>

👥 Jami ishtirokchilar — <b>{participants}</b>
🤝 Tasdiqlangan takliflar — <b>{referrals}</b>
🏁 Tanlov tugashiga — <b>{days} kun</b>
🕐 Yakuniy muddat — <b>{deadline}</b>

━━━━━━━━━━━━━━━━━━━━

🤝 Siz taklif qilgansiz — <b>{my_referrals}</b> nafar
📊 Sizning o'rningiz — <b>#{rank}</b>

{motivation}"""

STATS_TOP = "🎉 Siz TOP {places} talikdasiz! Shu sur'atda davom eting!"
STATS_CLOSE = "🔥 TOP {places} talikka juda oz qoldi — yana bir necha do'st yetarli!"
STATS_FAR = "🚀 Do'stlarni taklif qiling va TOP {places} talikka ko'tariling!"


# =========================================================================
#  6. IN-BOT REYTING (sayt tayyor bo'lmaganda)
# =========================================================================
BOARD_HEADER = "🏆 <b>TOP {n} — Liderlar</b>\n<i>Faqat tasdiqlangan takliflar hisobga olinadi.</i>\n"
BOARD_ROW = "{medal} {name} — <b>{referrals}</b> ta taklif"
BOARD_EMPTY = "Hozircha reyting bo'sh. Birinchi bo'ling! 🚀"
BOARD_YOU = "\n📍 Sizning o'rningiz — <b>#{rank}</b> ({referrals} ta taklif)"
# Sayt ishlayotganda `/reyting` buyrug'i shuni yuboradi. Havolada odamning
# o'z kodi bo'ladi — sayt uni ochib turib "siz nechanchisiz" deb aytadi.
BOARD_LINK = "🏆 Reyting: {url}"


# =========================================================================
#  7. SALOMLASHISH
# =========================================================================
# Botni birinchi marta ochgan odam ko'radigan birinchi satr. Ilgari bu
# o'rinda captcha turardi ("siz robot emasligingizni tekshiramiz");
# captcha olib tashlangach, salomlashish o'zi qoldi va u obuna
# ekranining ustiga qo'shib yuboriladi.
WELCOME = (
    "👋 <b>Assalomu alaykum!</b>\n"
    "UCraft Bukhara Camp 2026 taklif tanloviga xush kelibsiz."
)


# =========================================================================
#  8. MAJBURIY OBUNA
# =========================================================================
SUBSCRIBE = """📢 <b>Ishtirok etish uchun quyidagi kanallarga a'zo bo'ling:</b>

Bu tashkilotchilarning rasmiy kanallari — camp haqidagi barcha yangiliklar shu yerda e'lon qilinadi.

A'zo bo'lgach, pastdagi <b>"✅ Tekshirish"</b> tugmasini bosing."""

SUBSCRIBE_MISSING = "❌ Siz hali quyidagilarga a'zo bo'lmadingiz:\n\n{channels}"
SUBSCRIBE_OK = "✅ Ajoyib! Barcha kanallarga a'zo bo'ldingiz."


# =========================================================================
#  10. TAKLIF XABARLARI
# =========================================================================
REF_NEW = """🎉 <b>Yangi do'stingiz qo'shildi!</b>

👤 {name}
✅ <b>Taklifingiz hisobga olinadi</b> — tekshiruvdan o'tishi bilan, odatda bir necha soniyada.

<i>Faqat haqiqiy hisoblar hisoblanadi — Telegram hisobi o'chirilgan bo'lsa, taklif hisobdan chiqadi.</i>

Davom eting — har bir do'st +50 ball! 🚀"""

REF_CONFIRMED = "✅ <b>Tasdiqlandi!</b> Taklifingiz hisobga olindi.\n🤝 Jami: <b>{total}</b> ta taklif."

# ENDI YUBORILMAYDI. Obunadan chiqqani uchun taklif to'xtatilmaydi
# (tashkilotchilar qarori). Matn eski xabarlar va tarix uchun qoldi.
REF_SUSPENDED_INVITER = """⚠️ Do'stingiz <b>{name}</b> kanallardan biriga obunani bekor qildi.

Uning uchun olgan <b>taklifingiz vaqtincha to'xtatildi.</b>

Agar u 24 soat ichida qayta obuna bo'lsa — taklif qaytadi. Unga eslatib qo'ying! 🙂"""

# Faqat HALI TASDIQLANMAGAN taklif uchun eslatma sifatida yuboriladi.
# Tasdiqlangan taklif endi hech qachon to'xtatilmaydi, shuning uchun
# matn ham jazo emas, yo'l-yo'riq ohangida.
REF_SUSPENDED_INVITEE = """📢 <b>Bitta qadam qoldi!</b>

Sizni taklif qilgan do'stingizning taklifi hisobga olinishi uchun majburiy kanallarga a'zo bo'lishingiz kerak.

A'zo bo'lib, pastdagi tugmani bosing 👇"""

REF_RESTORED = "✅ Rahmat! Obuna tiklandi, taklif qaytarildi."

REF_REVOKED = """❌ <b>Taklif hisobdan chiqarildi.</b>

Sabab: {reason}

Bu sizning aybingiz emas — lekin qoidaga ko'ra faqat haqiqiy, faol hisoblar hisoblanadi.
Savolingiz bormi? {support} ga yozing."""

REASON_DEACTIVATED = "taklif qilgan do'stingizning Telegram hisobi o'chirilgan"
REASON_UNSUBSCRIBED = "taklif qilgan do'stingiz kanallardan chiqib ketgan"
REASON_TRUST = "do'stingizning hisobi shubhali deb topildi"
REASON_BANNED = "hisob qoidabuzarlik uchun bloklandi"

VELOCITY_WARN = """🚀 <b>Vau, juda tez ketyapsiz!</b> {count} ta do'st bir soatda — zo'r!

⏳ Shu sababli bu takliflar biroz uzoqroq tekshiriladi.
Bu oddiy xavfsizlik tartibi — halol ishlayotgan bo'lsangiz, hamma takliflaringiz hisobga olinadi. Davom eting! 💪"""


# =========================================================================
#  11. HAVOLA / RO'YXATDAN O'TISH XATOLARI
# =========================================================================
SELF_REFERRAL = "🙂 O'zingizni o'zingiz taklif qila olmaysiz. Havolani do'stlaringizga yuboring!"
LINK_EXPIRED = "⚠️ Bu havola eskirgan. Do'stingizdan yangi havola so'rang."
LINK_INVALID = "⚠️ Havola noto'g'ri. Do'stingizdan qaytadan so'rang."
ALREADY_REFERRED = "ℹ️ Siz allaqachon ro'yxatdan o'tgansiz. Havolangiz Profil bo'limida."
CONTEST_CLOSED = """🏁 <b>Tanlov yakunlandi!</b>

Yangi takliflar endi hisobga olinmaydi.

Natijalar tekshiruvdan so'ng e'lon qilinadi. Omad! 🍀"""


# =========================================================================
#  13. TUGMALAR
# =========================================================================
BTN_PARTICIPATE = "🚀 Ishtirok etish"
BTN_PROFILE = "👤 Profilim"
BTN_STATS = "📊 Statistika"
BTN_SHARE = "🔗 Ulashish"
BTN_LEADERS = "👥 Liderlar"
BTN_PROMO = "🖼 Promo post"
BTN_BACK = "↩️ Orqaga"
BTN_CHECK = "✅ Tekshirish"
BTN_SUBSCRIBE = "➕ {label}"


# =========================================================================
#  14. UMUMIY
# =========================================================================
ERROR = "😔 Xatolik yuz berdi. Biroz kutib, qaytadan urinib ko'ring."
BANNED = """🚫 <b>Hisobingiz tanlovdan chetlatilgan.</b>

Sabab: {reason}

Bu xato deb hisoblasangiz — {support} ga yozing."""
NOT_STARTED = "Botni ishga tushirish uchun /start yozing."
