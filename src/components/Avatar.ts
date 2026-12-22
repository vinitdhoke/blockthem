import { AVATAR_BG } from '../game/constants';
import { escapeHtml } from '../game/store';

export function renderAvatarBadge(avatar: string, size: 'sm' | 'md' | 'lg' = 'sm'): string {
  const safe = avatar || '🦊';
  const bg = AVATAR_BG[safe] ?? '#FFE3CC';
  return `<span class="avatar-badge avatar-${size}" style="background: ${bg};">${escapeHtml(safe)}</span>`;
}
