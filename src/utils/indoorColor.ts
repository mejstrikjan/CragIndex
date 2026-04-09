import { IndoorColor } from '../types';

const INDOOR_COLOR_APPEARANCE: Record<Exclude<IndoorColor, ''>, { fill: string; text: string }> = {
  Červená: { fill: '#D7263D', text: '#FFFFFF' },
  Modrá: { fill: '#2563EB', text: '#FFFFFF' },
  Zelená: { fill: '#2E8B57', text: '#FFFFFF' },
  'Žlutá': { fill: '#F4C430', text: '#1F2937' },
  Oranžová: { fill: '#F97316', text: '#1F2937' },
  Fialová: { fill: '#7C3AED', text: '#FFFFFF' },
  'Černá': { fill: '#111111', text: '#FFFFFF' },
  'Bílá': { fill: '#F8FAFC', text: '#1F2937' },
  'Růžová': { fill: '#EC4899', text: '#FFFFFF' },
  'Šedá': { fill: '#9CA3AF', text: '#1F2937' },
};

export function getIndoorColorAppearance(color: IndoorColor): { fill: string; text: string } | null {
  if (!color) {
    return null;
  }

  return INDOOR_COLOR_APPEARANCE[color] ?? null;
}
