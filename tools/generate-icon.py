#!/usr/bin/env python3
"""Gera o ícone do Winzapp.

Balão de conversa genérico verde desenhado por código.
Não usa o logotipo oficial do WhatsApp nem qualquer marca de terceiros.
Saída: build/icon.png (512x512) e build/icon.ico (vários tamanhos).
Requer Pillow: pip install Pillow
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"
SIZE = 512

GREEN = (0, 168, 132, 255)      # verde genérico de conversa
GREEN_DARK = (7, 94, 84, 255)
WHITE = (255, 255, 255, 255)


def draw_icon(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    s = size / SIZE

    # Balão arredondado
    d.rounded_rectangle(
        [56 * s, 64 * s, 456 * s, 384 * s],
        radius=96 * s,
        fill=GREEN,
    )
    # Rabinho do balão (canto inferior esquerdo)
    d.polygon(
        [(120 * s, 360 * s), (104 * s, 456 * s), (232 * s, 384 * s)],
        fill=GREEN,
    )
    # Três pontos de conversa
    cy = 224 * s
    r = 34 * s
    for cx in (156, 256, 356):
        d.ellipse([cx * s - r, cy - r, cx * s + r, cy + r], fill=WHITE)
    # Contorno sutil para destacar em fundo claro
    d.rounded_rectangle(
        [56 * s, 64 * s, 456 * s, 384 * s],
        radius=96 * s,
        outline=GREEN_DARK,
        width=max(1, int(6 * s)),
    )
    return img


def main() -> None:
    BUILD.mkdir(parents=True, exist_ok=True)
    icon = draw_icon(SIZE)
    icon.save(BUILD / "icon.png")
    icon.save(
        BUILD / "icon.ico",
        format="ICO",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    print(f"Ícones gerados em {BUILD}")


if __name__ == "__main__":
    main()
