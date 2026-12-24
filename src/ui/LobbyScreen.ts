import type { MatchManager } from '../multiplayer/MatchManager';
import type { LobbySlot } from '../multiplayer/NetworkProtocol';
import { isDifficulty } from '../config/difficulty';
import { explainNet } from './NetText';
import { TEAM_NAMES, TEAM_SHAPES, icon, teamBadge } from './icons';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** One line per place on the team. Pure, so it is unit-tested. */
export interface SlotRow {
  kind: 'you' | 'player' | 'bot' | 'empty';
  title: string;
  sub: string;
  host: boolean;
  state: 'ready' | 'waiting' | 'bot' | '';
}

export function slotRows(slots: (LobbySlot | undefined)[], teamSize: number, me: string, hostId: string | null): SlotRow[] {
  return [0, 1, 2, 3].map((i) => {
    const s = slots[i];
    const who = `${TEAM_NAMES[i]} carrier`;
    if (!s) return i < teamSize
      ? { kind: 'bot', title: who, sub: 'Bot, until a friend joins', host: false, state: 'bot' }
      : { kind: 'empty', title: who, sub: 'Free place', host: false, state: '' };
    if (s.kind === 'ai') return { kind: 'bot', title: who, sub: 'Bot', host: false, state: 'bot' };
    const you = s.peer === me;
    const host = s.peer === hostId;
    return { kind: you ? 'you' : 'player', title: who, sub: [you ? 'You' : 'Friend', host ? 'host' : ''].filter(Boolean).join(', '), host, state: s.ready ? 'ready' : 'waiting' };
  });
}

/** Who came and went between two lobby states, in words. */
export function lobbyNews(before: LobbySlot[], after: LobbySlot[], me: string): string {
  const peers = (l: LobbySlot[]) => l.filter((s) => s.kind === 'human' && s.peer && s.peer !== me);
  const joined = peers(after).filter((s) => !before.some((b) => b.peer === s.peer));
  const left = peers(before).filter((s) => !after.some((a) => a.peer === s.peer));
  const say = (n: number, verb: string) => (n === 1 ? `A friend ${verb}` : `${n} friends ${verb}`);
  return [joined.length && before.length ? say(joined.length, 'joined!') : '', left.length ? `${say(left.length, 'left')}.` : ''].filter(Boolean).join(' ');
}

export interface LobbyActions {
  create: () => void;
  quick: () => void;
  join: (code: string) => void;
  back: () => void;
  leave: () => void;
  click: () => void;
}

/** Online menus: create/join screen and the room (waiting) screen. */
export class LobbyScreen {
  private before: LobbySlot[] = [];
  private news = '';
  private newsUntil = 0;

  constructor(
    private actions: LobbyActions,
    private inviteUrl: (code: string) => Promise<string>,
  ) {
    const on = (id: string, fn: () => void) =>
      ($(id).onclick = () => {
        actions.click();
        fn();
      });
    on('btn-create', actions.create);
    on('btn-quick', actions.quick);
    on('btn-join', () => this.submitJoin());
    on('btn-online-back', actions.back);
    on('btn-room-leave', actions.leave);
    $<HTMLInputElement>('join-code').addEventListener('keydown', (e) => {
      if (e.key === 'Escape') return; // Back
      e.stopPropagation(); // typing a code must not move the player
      if (e.key === 'Enter') this.submitJoin();
    });
  }

  private submitJoin(): void {
    const code = $<HTMLInputElement>('join-code').value.trim();
    if (code) this.actions.join(code);
    else this.status('online-status', 'Type the room code your friend sent you.', true);
  }

  status(id: 'online-status' | 'room-status', text: string, error = false): void {
    const el = $(id);
    el.textContent = text;
    el.classList.toggle('error', error);
  }

  /** A transport's error, in plain words, where the player is looking. */
  problem(id: 'online-status' | 'room-status', raw: string): void {
    const p = explainNet(raw);
    if (id === 'room-status') this.connection(p.over ? 'bad' : 'wait', p.text);
    else this.status(id, p.text, true);
  }

  setBusy(busy: boolean): void {
    for (const id of ['btn-create', 'btn-quick', 'btn-join']) $<HTMLButtonElement>(id).disabled = busy;
  }

  private connection(state: 'ok' | 'wait' | 'bad', text: string): void {
    const el = $('room-conn');
    el.className = `conn ${state === 'ok' ? '' : state}`;
    if (el.textContent !== text) el.textContent = text;
  }

  /** The live line under the room code (call about once a second while the room is open). */
  ping(mm: MatchManager): void {
    if ($('room-conn').classList.contains('bad')) return; // the room is gone; don't pretend otherwise
    const humans = mm.humans;
    const people = `${humans} ${humans === 1 ? 'player' : 'players'} here`;
    if (mm.isHost()) return this.connection('ok', `Connected. You’re the host · ${people}`);
    if (!mm.slots.length) return this.connection('wait', 'Joining the room…');
    const ms = mm.hostId ? mm.transport.latency(mm.hostId) : null;
    this.connection('ok', `Connected to the host${ms !== null ? ` · ${Math.round(ms)} ms` : ''} · ${people}`);
  }

  /** Forget the last room (entering a new one). */
  reset(): void {
    this.before = [];
    this.news = '';
    $('room-conn').className = 'conn wait';
    $('room-conn').textContent = 'Joining the room…';
  }

  /** Re-draw the room screen from the match state. */
  render(mm: MatchManager): void {
    const news = lobbyNews(this.before, mm.slots, mm.me);
    if (news) {
      this.news = news;
      this.newsUntil = performance.now() + 5000;
    }
    this.before = mm.slots.map((s) => ({ ...s }));

    $('room-code').textContent = mm.code ?? '----';
    $('btn-copy').onclick = async () => {
      this.actions.click();
      const url = await this.inviteUrl(mm.code ?? '');
      try {
        await navigator.clipboard.writeText(url);
        this.status('room-status', 'Invite link copied. Send it to your friends!');
      } catch {
        this.status('room-status', `Share this link: ${url}`);
      }
    };
    const host = mm.isHost();
    for (const el of document.querySelectorAll<HTMLInputElement>('input[name="room-route"]')) {
      el.checked = el.value === mm.sim.course;
      el.disabled = !host;
      el.onchange = () => {
        this.actions.click();
        mm.setCourse(el.value === 'endless' ? 'endless' : 'story');
      };
    }
    for (const el of document.querySelectorAll<HTMLInputElement>('input[name="room-difficulty"]')) {
      el.checked = el.value === mm.sim.difficulty;
      el.disabled = !host;
      el.onchange = () => {
        if (!isDifficulty(el.value)) return;
        this.actions.click();
        mm.setDifficulty(el.value);
      };
    }
    $('room-slots').innerHTML = slotRows(mm.slots, mm.teamSize, mm.me, mm.hostId)
      .map((r, i) => {
        const state = r.state === 'ready' ? `<span class="state ok">${icon('check')}Ready</span>` : r.state === 'waiting' ? `<span class="state">${icon('clock')}Not ready</span>` : r.state === 'bot' ? `<span class="state bot">${icon('bot')}Bot</span>` : '';
        return `<div class="slot ${r.kind}" data-shape="${TEAM_SHAPES[i]}">${teamBadge(i)}<div><b>${r.title}${r.host ? icon('crown') : ''}</b><small>${r.sub}</small></div>${state}</div>`;
      })
      .join('');
    $('room-team').style.display = host ? '' : 'none';
    document.querySelectorAll<HTMLButtonElement>('#room-team-chips .chip').forEach((b) => {
      const n = Number(b.dataset.size);
      b.classList.toggle('selected', n === mm.teamSize);
      b.setAttribute('aria-pressed', String(n === mm.teamSize));
      b.onclick = () => {
        this.actions.click();
        mm.setTeamSize(n);
      };
    });
    const me = mm.slots[mm.mySlot];
    const ready = $<HTMLButtonElement>('btn-ready');
    ready.style.display = host ? 'none' : '';
    ready.innerHTML = me?.ready ? `${icon('cross')}NOT READY` : `${icon('check')}I’M READY`;
    ready.onclick = () => {
      this.actions.click();
      mm.setReady(!me?.ready);
    };
    const start = $<HTMLButtonElement>('btn-start');
    start.style.display = host ? '' : 'none';
    start.disabled = !mm.allReady;
    start.innerHTML = `${icon('play')}${mm.humans < 2 ? 'START WITH BOTS' : 'START'}`;
    start.onclick = () => {
      this.actions.click();
      mm.startGame();
    };
    const waiting = mm.slots.filter((s) => s.kind === 'human' && !s.ready).length;
    const what = host
      ? mm.humans < 2
        ? 'Share the code, or start now with bots.'
        : mm.allReady
          ? 'Everyone is ready!'
          : `Waiting for ${waiting} ${waiting === 1 ? 'friend' : 'friends'} to press READY…`
      : me?.ready
        ? 'You’re ready. Waiting for the host to start…'
        : 'Press READY when you are. The host picks the route.';
    this.status('room-status', `${performance.now() < this.newsUntil ? `${this.news} ` : ''}${what}`);
    this.ping(mm);
  }
}
