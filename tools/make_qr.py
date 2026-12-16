# Usage:  python make_qr.py https://your-site.netlify.app/
# Needs:  pip install qrcode pillow
import sys, qrcode
from PIL import Image, ImageDraw, ImageFont
url = sys.argv[1] if len(sys.argv) > 1 else input("Unga game URL (https://...): ").strip()
W, H = 1712, 1080   # 85.6 x 54 mm (ATM card size)
def font(sz):
    for p in ["DejaVuSans-Bold.ttf","/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf","arialbd.ttf","/System/Library/Fonts/Supplemental/Arial Bold.ttf"]:
        try: return ImageFont.truetype(p, sz)
        except Exception: pass
    return ImageFont.load_default()
f1, f2 = font(120), font(56)
qr = qrcode.QRCode(border=2, box_size=18, error_correction=qrcode.constants.ERROR_CORRECT_Q)
qr.add_data(url); qr.make()
q = qr.make_image(fill_color="black", back_color="white").convert("RGB").resize((640, 640))
back = Image.new("RGB", (W, H), (10, 16, 48)); b = ImageDraw.Draw(back)
sq = 40
for c in range(W // sq + 1):
    for r, y in ((0, 0), (1, H - sq)):
        b.rectangle([c*sq, y, c*sq+sq, y+sq], fill=(255,255,255) if (c + r) % 2 else (20,20,20))
b.rounded_rectangle([20, 60, W-20, H-60], 40, outline=(255, 214, 0), width=10)
back.paste(q, (100, 250))
b.text((100, 100), "SCAN TO RACE", font=f1, fill=(255, 234, 0))
for i, (t, c) in enumerate([("1. QR scan pannu", (255,255,255)), ("2. Camera allow pannu", (255,255,255)),
                            ("3. Card FRONT kaattu", (0,229,255)), ("4. Race pannu! 🏁", (255,64,129))]):
    b.text((820, 270 + i*105), t.replace(" 🏁", ""), font=f2, fill=c)
back.save("card-BACK.png"); q.save("qr-only.png")
print("Saved card-BACK.png and qr-only.png -> card-FRONT.png oda ottunga")
