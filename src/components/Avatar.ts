import { AVATAR_BG } from '../game/constants';
import { escapeHtml } from '../game/store';

export function renderAvatarBadge(avatar: string, size: 'sm' | 'md' | 'lg' = 'sm'): string {
  const safe = avatar || '🦊';
  const bg = AVATAR_BG[safe] ?? '#3a3733';
  return `<span class="avatar-badge avatar-${size} avatar-animated" style="background: linear-gradient(145deg, ${bg} 0%, #262522 140%);"><span class="avatar-char">${escapeHtml(safe)}</span></span>`;
}
