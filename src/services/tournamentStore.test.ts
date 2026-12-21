import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/supabase', () => ({
  isSupabaseConfigured: false,
  supabase: null,
}));

import { applyBall } from '../engine/cricket';
import {
  clearPendingOpsForMatch,
  enqueueBallOp,
  flushPendingBallOps,
  loadPendingOps,
  popLastPendingOpForMatch,
} from './ballQueue';
import {
  createMatch,
  fetchMatchById,
  fetchTournamentBundle,
  resetDemoData,
  savePlayer,
  saveTeam,
  signInAdmin,
  signOutAdmin,
  getSessionEmail,
  commitMatchState,
  undoLastBall,
} from './tournamentStore';
import { startMatchInnings1 } from '../engine/cricket';

// Minimal localStorage mock for Node Vitest environment
function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    },
  };
}

describe('Tournament Store & Offline Ball Queue (Demo Mode)', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    vi.stubGlobal('navigator', { onLine: true });
    resetDemoData();
  });

  it('rejects demo/testing admin login when Supabase Auth is not configured and reads seeded tournament data', async () => {
    expect(await getSessionEmail()).toBeNull();
    await expect(signInAdmin('test@example.com', 'password123')).rejects.toThrow(
      /Supabase Auth/i
    );
    expect(await getSessionEmail()).toBeNull();

    const bundle = await fetchTournamentBundle();
    expect(bundle.teams.length).toBeGreaterThanOrEqual(4);
    expect(bundle.matches.some((m) => m.status === 'live')).toBe(true);

    await signOutAdmin();
    expect(await getSessionEmail()).toBeNull();
  });

  it('creates team, players, match, scores queued balls idempotently, and undoes reliably', async () => {
    const t1 = await saveTeam({ name: 'Alpha Boxers', short_name: 'ALP', logo_url: null });
    const t2 = await saveTeam({ name: 'Beta Kings', short_name: 'BET', logo_url: null });

    const p1 = await savePlayer({
      team_id: t1.id,
      name: 'Player One',
      role: 'Batsman',
      is_captain: true,
      jersey_number: 1,
      photo_url: null,
    });
    const p2 = await savePlayer({
      team_id: t1.id,
      name: 'Player Two',
      role: 'All-Rounder',
      is_captain: false,
      jersey_number: 2,
      photo_url: null,
    });
    const b1 = await savePlayer({
      team_id: t2.id,
      name: 'Bowler One',
      role: 'Bowler',
      is_captain: true,
      jersey_number: 9,
      photo_url: null,
    });

    const match = await createMatch({
      match_number: 9,
      team_a_id: t1.id,
      team_b_id: t2.id,
      overs_limit: 6,
    });

    const startedState = startMatchInnings1({
      prevState: match.live_state,
      oversLimit: 6,
      battingTeamId: t1.id,
      bowlingTeamId: t2.id,
      strikerId: p1.id,
      nonStrikerId: p2.id,
      bowlerId: b1.id,
    });

    const liveMatch = await commitMatchState({
      matchId: match.id,
      expectedSeq: 0,
      nextLiveState: startedState,
      nextStatus: 'live',
      tossWinnerId: t1.id,
      tossDecision: 'bat',
      battingFirstId: t1.id,
    });

    const teamsInfo = {
      teamAId: t1.id,
      teamAName: t1.name,
      teamBId: t2.id,
      teamBName: t2.name,
      battingSquadSize: 2,
    };

    const res = applyBall(liveMatch.live_state, { runsBat: 6 }, teamsInfo);
    enqueueBallOp({
      matchId: match.id,
      clientBallId: crypto.randomUUID(),
      expectedSeq: liveMatch.live_state.seq,
      event: res.event,
      prevLiveState: liveMatch.live_state,
      prevStatus: liveMatch.status,
      prevWinnerId: liveMatch.winner_id,
      prevResultText: liveMatch.result_text,
      nextLiveState: res.nextState,
      nextStatus: res.nextStatus,
      winnerId: res.winnerId,
      resultText: res.resultText,
      createdAt: Date.now(),
    });

    expect(loadPendingOps(match.id)).toHaveLength(1);
    const flush = await flushPendingBallOps(match.id);
    expect(flush.flushedCount).toBe(1);
    expect(flush.remainingCount).toBe(0);

    const updated = await fetchMatchById(match.id);
    expect(updated?.live_state.innings1?.runs).toBe(6);

    // Undo restores back to 0/0
    const undone = await undoLastBall(match.id);
    expect(undone.ok).toBe(true);
    expect(undone.match.live_state.innings1?.runs).toBe(0);

    // Offline undo pops pending op directly
    enqueueBallOp({
      matchId: match.id,
      clientBallId: crypto.randomUUID(),
      expectedSeq: undone.match.live_state.seq,
      event: res.event,
      prevLiveState: undone.match.live_state,
      prevStatus: 'live',
      prevWinnerId: null,
      prevResultText: null,
      nextLiveState: res.nextState,
      nextStatus: 'live',
      winnerId: null,
      resultText: null,
      createdAt: Date.now(),
    });
    const popped = popLastPendingOpForMatch(match.id);
    expect(popped?.prevLiveState.innings1?.runs).toBe(0);
    clearPendingOpsForMatch(match.id);
  });

  it('prevents assigning more than one captain per team until existing captain is unchecked', async () => {
    const team = await saveTeam({ name: 'Single Cap XI', short_name: 'SCX', logo_url: null });
    const cap = await savePlayer({
      team_id: team.id,
      name: 'First Cap',
      role: 'Batsman',
      is_captain: true,
      jersey_number: 7,
      photo_url: null,
    });

    await expect(
      savePlayer({
        team_id: team.id,
        name: 'Second Cap',
        role: 'Bowler',
        is_captain: true,
        jersey_number: 10,
        photo_url: null,
      })
    ).rejects.toThrow(/already Captain/i);

    // Uncheck First Cap, then Second Cap succeeds
    await savePlayer({
      id: cap.id,
      team_id: team.id,
      name: cap.name,
      role: cap.role,
      is_captain: false,
      jersey_number: cap.jersey_number,
      photo_url: null,
    });

    const newCap = await savePlayer({
      team_id: team.id,
      name: 'Second Cap',
      role: 'Bowler',
      is_captain: true,
      jersey_number: 10,
      photo_url: null,
    });
    expect(newCap.is_captain).toBe(true);
  });
});
