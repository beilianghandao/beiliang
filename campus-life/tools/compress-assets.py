"""压缩角色素材：头像缩成 128px 缩略图，立绘 / 走路帧限制到 300px 高。

改动素材后重新跑一次即可：
    python tools/compress-assets.py

- `*_avatar.png`：界面里只当几十像素的小头像用，1024px 原图太浪费；
  缩到 128×128 并做 128 色调色板压缩，单张从 ~1MB 降到 ~6KB。
- 其余 `*_standee*.png` / `*_walk*.png`：渲染高度只有 138~152px（2x 屏约 300px），
  保留 300px 高、PNG 无损优化，足够清晰又能省掉一半以上体积。
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ASSET_DIRS = [
    ROOT / 'web' / 'assets' / 'characters',
    ROOT / 'miniprogram' / 'assets' / 'characters',
]
AVATAR_SIZE = 128
STANDEE_HEIGHT = 300


def compress_avatar(path: Path) -> bool:
    image = Image.open(path)
    if image.size == (AVATAR_SIZE, AVATAR_SIZE) and path.stat().st_size < 20 * 1024:
        return False
    image = image.convert('RGBA').resize((AVATAR_SIZE, AVATAR_SIZE), Image.LANCZOS)
    quantized = image.quantize(colors=128, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    temp = path.with_suffix('.tmp.png')
    quantized.save(temp, format='PNG', optimize=True)
    temp.replace(path)
    return True


def compress_standee(path: Path) -> bool:
    image = Image.open(path)
    width, height = image.size
    if height <= STANDEE_HEIGHT:
        return False
    new_height = STANDEE_HEIGHT
    new_width = max(1, round(width * new_height / height))
    resized = image.convert('RGBA').resize((new_width, new_height), Image.LANCZOS)
    temp = path.with_suffix('.tmp.png')
    resized.save(temp, format='PNG', optimize=True)
    temp.replace(path)
    return True


def run():
    for directory in ASSET_DIRS:
        if not directory.exists():
            continue
        before = sum(path.stat().st_size for path in directory.glob('*.png'))
        avatars = standees = 0
        for path in sorted(directory.glob('*.png')):
            if path.name.endswith('_avatar.png'):
                avatars += int(compress_avatar(path))
            else:
                standees += int(compress_standee(path))
        after = sum(path.stat().st_size for path in directory.glob('*.png'))
        print(f'{directory.relative_to(ROOT)}: {before / 1048576:.2f}MB -> {after / 1048576:.2f}MB '
              f'(avatar {avatars}, standee/walk {standees})')


if __name__ == '__main__':
    run()
