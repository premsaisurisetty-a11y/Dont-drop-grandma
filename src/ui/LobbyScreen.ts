import { PLAYER_COLOURS } from '../sim/Simulation';
import type { MatchManager } from '../multiplayer/MatchManager';
import { isDifficulty } from '../config/difficulty';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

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
      e.stopPropagation(); // typing a code must not move the player
      if (e.key === 'Enter') this.submitJoin();
    });
  }

  private submitJoin(): void {
    const code = $<HTMLInputElement>('join-code').value.trim();
    if (code) this.actions.join(code);
    else this.status('online-status', 'Type the room code your friend sent you', true);
  }

  status(id: 'online-status' | 'room-status', text: string, error = false): void {
    const el = $(id);
    el.textContent = text;
    el.classList.toggle('error', error);
  }

  setBusy(busy: boolean): void {
    for (const id of ['btn-create', 'btn-quick', 'btn-join']) $<HTMLButtonElement>(id).disabled = busy;
  }

  /** Re-draw the room screen from the match state. */
  render(mm: MatchManager): void {
    $('room-code').textContent = mm.code ?? '----';
    $('btn-copy').onclick = async () => {
      const url = await this.inviteUrl(mm.code ?? '');
      try {
        await navigator.clipboard.writeText(url);
        this.status('room-status', 'Invite link copied — send it to your friends!');
      } catch {
        this.status('room-status', `Share this link: ${url}`);
      }
    };
    const host = mm.isHost();
    const route = $<HTMLSelectElement>('room-route');
    route.value = mm.sim.course;
    route.disabled = !host;
    route.onchange = () => mm.setCourse(route.value === 'endless' ? 'endless' : 'story');
    const difficulty = $<HTMLSelectElement>('room-difficulty');
    difficulty.value = mm.sim.difficulty;
    difficulty.disabled = !host;
    difficulty.onchange = () => { if (isDifficulty(difficulty.value)) mm.setDifficulty(difficulty.value); };
    const rows: string[] = [];
    for (let i = 0; i < 4; i++) {
      const s = mm.slots[i];
      const filledByBot = !s && i < mm.teamSize;
      if (s) {
        const you = s.peer === mm.me;
        const isHost = s.peer === mm.hostId;
        const state = s.kind === 'ai' ? '🤖 bot' : s.ready ? '✅ ready' : '⏳ not ready';
        rows.push(`<div class="slot"><span class="dot" style="background:${hex(PLAYER_COLOURS[i]!)}"></span>${s.name}${you ? ' (you)' : ''}${isHost ? ' 👑' : ''}<span class="state">${state}</span></div>`);
      } else
        rows.push(
          `<div class="slot empty"><span class="dot" style="background:${hex(PLAYER_COLOURS[i]!)}"></span>${filledByBot ? 'Bot (until someone joins)' : 'Empty'}<span class="state">${filledByBot ? '🤖' : ''}</span></div>`,
        );
    }
    $('room-slots').innerHTML = rows.join('');
    $('room-team').style.display = host ? 'flex' : 'none';
    document.querySelectorAll<HTMLButtonElement>('#room-team-chips .chip').forEach((b) => {
      b.classList.toggle('selected', Number(b.dataset.size) === mm.teamSize);
      b.onclick = () => {
        this.actions.click();
        mm.setTeamSize(Number(b.dataset.size));
      };
    });
    const me = mm.slots[mm.mySlot];
    const ready = $<HTMLButtonElement>('btn-ready');
    ready.style.display = host ? 'none' : 'inline-block';
    ready.textContent = me?.ready ? 'NOT READY' : "I'M READY";
    ready.onclick = () => {
      this.actions.click();
      mm.setReady(!me?.ready);
    };
    const start = $<HTMLButtonElement>('btn-start');
    start.style.display = host ? 'inline-block' : 'none';
    start.disabled = !mm.allReady;
    start.textContent = mm.humans < 2 ? 'START (with bots)' : 'START';
    start.onclick = () => {
      this.actions.click();
      mm.startGame();
    };
    if (host) this.status('room-status', mm.allReady ? 'Everyone is ready!' : 'Waiting for everyone to be ready…');
    else this.status('room-status', me?.ready ? 'Waiting for the host to start…' : 'Press READY when you are');
  }
}
