import { readableInk } from './NodePalette'
export class ThemePalette {
  static readonly presets = {
    green: '#8fae94',
    pink: '#e9a9bb',
    blue: '#a7c9ea',
  } as const

  static readonly storageKey = 'diary.accentColor.v1'

  static normalize(value: string): string {
    if (!/^#[0-9a-fA-F]{6}$/.test(value)) throw new Error('主题色必须是六位十六进制颜色')
    return value.toLowerCase()
  }

  static contrast(a: string, b: string): number {
    const luminance = (hex: string) => {
      const c = [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      return c[0]! * 0.2126 + c[1]! * 0.7152 + c[2]! * 0.0722
    }
    const x = luminance(a),
      y = luminance(b)
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
  }
  static tokens(value: string, dark: boolean): Record<string, string> {
    const color = this.normalize(value)
    const mix = (other: string, amount: number) =>
      '#' +
      [1, 3, 5]
        .map((i) =>
          Math.round(
            parseInt(color.slice(i, i + 2), 16) * (1 - amount) +
              parseInt(other.slice(i, i + 2), 16) * amount,
          )
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    const surface = dark ? '#171717' : '#ffffff',
      text = dark ? '#fafafa' : '#171717'
    let amount = 0,
      primary = color
    while (this.contrast(primary, surface) < 4.6 && amount < 1) {
      amount = Math.min(1, amount + 0.02)
      primary = mix(dark ? '#ffffff' : '#000000', amount)
    }
    const active = mix(surface, dark ? 0.78 : 0.88),
      hover = mix(surface, dark ? 0.68 : 0.8)
    return {
      '--diary-theme-color': color,
      '--primary': primary,
      '--primary-foreground': readableInk('#ffffff', primary),
      '--accent': active,
      '--accent-foreground': readableInk(text, active),
      '--ring': mix(dark ? '#ffffff' : '#111111', 0.48),
      '--sidebar-primary': primary,
      '--sidebar-primary-foreground': readableInk('#ffffff', primary),
      '--sidebar-accent': active,
      '--sidebar-accent-foreground': readableInk(text, active),
      '--sidebar-ring': mix(dark ? '#ffffff' : '#111111', 0.48),
      '--diary-brand': primary,
      '--diary-brand-foreground': readableInk('#ffffff', primary),
      '--diary-active': active,
      '--diary-active-hover': hover,
      '--diary-active-foreground': readableInk(text, active),
      '--diary-heading': text,
    }
  }

  static load(storage: Pick<Storage, 'getItem'>): string {
    try {
      return this.normalize(storage.getItem(this.storageKey) ?? this.presets.green)
    } catch {
      return this.presets.green
    }
  }

  static save(storage: Pick<Storage, 'setItem'>, value: string): string {
    const normalized = this.normalize(value)
    storage.setItem(this.storageKey, normalized)
    return normalized
  }
}
