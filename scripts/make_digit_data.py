"""Write site/assets/js/digits-data.js: the train images of Webinar 1's digits model.

The split is the one in the webinar notebook: load_digits(), 60% train, then the rest
split in half into validation and test, random_state=42 both times. Each pixel (0 to 16)
is stored as one character of CODES, 64 characters per image.

Run:  python scripts/make_digit_data.py
"""
from pathlib import Path

from sklearn.datasets import load_digits
from sklearn.model_selection import train_test_split

CODES = "0123456789abcdefg"
OUT = Path(__file__).resolve().parents[1] / "site" / "assets" / "js" / "digits-data.js"


def main() -> None:
    digits = load_digits()
    X_train, _, y_train, _ = train_test_split(digits.data, digits.target, test_size=0.4, random_state=42)
    pixels = "".join(CODES[int(v)] for v in X_train.ravel())
    labels = "".join(str(int(v)) for v in y_train)
    OUT.write_text(f'window.OS_DIGITS={{labels:"{labels}",pixels:"{pixels}"}};\n', encoding="utf-8")
    print(f"{OUT.name}: {len(labels)} train images, {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
