import { emptyLiveState } from '../engine/cricket';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type {
  BallEvent,
  LiveState,
  Match,
  MatchStatus,
  Player,
  PlayerRole,
  Team,
  TossDecision,
} from '../types/tournament';
import { compressImageFile } from '../utils/imageCompress';
import { createInitialDemoDatabase, type DemoDatabase } from './demoSeed';

const DEMO_STORAGE_KEY = 'turf_hunter_demo_db_v1';
const DEMO_CHANNEL_NAME = 'turf-hunter-demo-sync';

function getBroadcast(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  return new BroadcastChannel(DEMO_CHANNEL_NAME);
}

function loadDemoDb(): DemoDatabase {
  const raw = localStorage.getItem(DEMO_STORAGE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw) as DemoDatabase;
    } catch {
      // fall through to reseed
    }
  }
  const seeded = createInitialDemoDatabase();
  localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(seeded));
  return seeded;
}

function saveDemoDb(db: DemoDatabase, changedMatchId?: string) {
  localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(db));
  const ch = getBroadcast();
  if (ch) {
    ch.postMessage({ type: 'db_update', matchId: changedMatchId ?? null, ts: Date.now() });
    ch.close();
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image data'));
    reader.readAsDataURL(blob);
  });
}

// ---------- AUTH ----------

export async function getSessionEmail(): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase) {
    return null;
  }
  const { data } = await supabase.auth.getSession();
  return data.session?.user?.email ?? null;
}

export function onAuthChange(cb: (email: string | null) => void): () => void {
  if (!isSupabaseConfigured || !supabase) {
    cb(null);
    return () => {};
  }
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    cb(session?.user?.email ?? null);
  });
  return () => data.subscription.unsubscribe();
}

export async function signInAdmin(email: string, password: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(
      'Admin login requires Supabase Auth to be configured (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY).'
    );
  }
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw error;
}

export async function signOutAdmin(): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    return;
  }
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

// ---------- READS ----------

export async function fetchTournamentBundle(): Promise<{
  teams: Team[];
  players: Player[];
  matches: Match[];
}> {
  if (!isSupabaseConfigured || !supabase) {
    const db = loadDemoDb();
    return {
      teams: [...db.teams],
      players: [...db.players],
      matches: [...db.matches].sort((a, b) => a.match_number - b.match_number),
    };
  }

  const [teamsRes, playersRes, matchesRes] = await Promise.all([
    supabase.from('teams').select('*').order('created_at', { ascending: true }),
    supabase.from('players').select('*').order('created_at', { ascending: true }),
    supabase.from('matches').select('*').order('match_number', { ascending: true }),
  ]);

  if (teamsRes.error) throw teamsRes.error;
  if (playersRes.error) throw playersRes.error;
  if (matchesRes.error) throw matchesRes.error;

  return {
    teams: (teamsRes.data ?? []) as Team[],
    players: (playersRes.data ?? []) as Player[],
    matches: (matchesRes.data ?? []) as Match[],
  };
}

export async function fetchMatchById(matchId: string): Promise<Match | null> {
  if (!isSupabaseConfigured || !supabase) {
    const db = loadDemoDb();
    return db.matches.find((m) => m.id === matchId) ?? null;
  }
  const { data, error } = await supabase
    .from('matches')
    .select('*')
    .eq('id', matchId)
    .maybeSingle();
  if (error) throw error;
  return (data as Match | null) ?? null;
}

export async function fetchMatchBalls(matchId: string): Promise<BallEvent[]> {
  if (!isSupabaseConfigured || !supabase) {
    const db = loadDemoDb();
    return db.ball_events
      .filter((b) => b.match_id === matchId)
      .sort((a, b) => a.seq - b.seq);
  }
  const { data, error } = await supabase
    .from('ball_events')
    .select('*')
    .eq('match_id', matchId)
    .order('seq', { ascending: true });
  if (error) throw error;
  return (data ?? []) as BallEvent[];
}

// ---------- REALTIME SUBSCRIPTIONS + POLLING FALLBACK ----------

export function subscribeToMatch(
  matchId: string,
  onMatch: (match: Match) => void,
  onStatus?: (mode: 'realtime' | 'polling' | 'reconnecting') => void
): () => void {
  if (!isSupabaseConfigured || !supabase) {
    onStatus?.('realtime');
    const ch = getBroadcast();
    const handleMsg = (msg: MessageEvent) => {
      if (!msg.data?.matchId || msg.data.matchId === matchId) {
        const latest = loadDemoDb().matches.find((m) => m.id === matchId);
        if (latest) onMatch(latest);
      }
    };
    ch?.addEventListener('message', handleMsg);

    const handleStorage = (e: StorageEvent) => {
      if (e.key === DEMO_STORAGE_KEY) {
        const latest = loadDemoDb().matches.find((m) => m.id === matchId);
        if (latest) onMatch(latest);
      }
    };
    window.addEventListener('storage', handleStorage);

    return () => {
      ch?.removeEventListener('message', handleMsg);
      ch?.close();
      window.removeEventListener('storage', handleStorage);
    };
  }

  let disposed = false;
  let pollTimer: number | null = null;
  let channel: ReturnType<typeof supabase.channel> | null = null;

  const stopPolling = () => {
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const startPolling = () => {
    if (pollTimer !== null || disposed) return;
    onStatus?.('polling');
    pollTimer = window.setInterval(async () => {
      if (document.hidden || disposed) return;
      try {
        const latest = await fetchMatchById(matchId);
        if (latest && !disposed) onMatch(latest);
      } catch {
        // silent retry on next tick
      }
    }, 5000);
  };

  const connectChannel = () => {
    if (disposed || document.hidden || !supabase) return;
    if (channel) {
      supabase.removeChannel(channel);
      channel = null;
    }
    onStatus?.('reconnecting');
    channel = supabase
      .channel(`match-live-${matchId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'matches',
          filter: `id=eq.${matchId}`,
        },
        (payload) => {
          if (payload.new && !disposed) {
            onMatch(payload.new as Match);
          }
        }
      )
      .subscribe((status) => {
        if (disposed) return;
        if (status === 'SUBSCRIBED') {
          stopPolling();
          onStatus?.('realtime');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          startPolling();
        }
      });
  };

  const handleVisibility = async () => {
    if (!supabase || disposed) return;
    if (document.hidden) {
      stopPolling();
      if (channel) {
        supabase.removeChannel(channel);
        channel = null;
      }
    } else {
      const latest = await fetchMatchById(matchId).catch(() => null);
      if (latest && !disposed) onMatch(latest);
      connectChannel();
    }
  };

  connectChannel();
  document.addEventListener('visibilitychange', handleVisibility);

  return () => {
    disposed = true;
    stopPolling();
    document.removeEventListener('visibilitychange', handleVisibility);
    if (channel && supabase) {
      supabase.removeChannel(channel);
    }
  };
}

export function subscribeToMatchesList(onAnyChange: () => void): () => void {
  if (!isSupabaseConfigured || !supabase) {
    const ch = getBroadcast();
    const handleMsg = () => onAnyChange();
    ch?.addEventListener('message', handleMsg);
    const handleStorage = (e: StorageEvent) => {
      if (e.key === DEMO_STORAGE_KEY) onAnyChange();
    };
    window.addEventListener('storage', handleStorage);
    return () => {
      ch?.removeEventListener('message', handleMsg);
      ch?.close();
      window.removeEventListener('storage', handleStorage);
    };
  }

  const ch = supabase
    .channel('matches-list-updates')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'matches' },
      () => onAnyChange()
    )
    .subscribe();

  return () => {
    supabase?.removeChannel(ch);
  };
}

// ---------- ADMIN WRITES ----------

export async function uploadImage(
  folder: 'teams' | 'players',
  file: File
): Promise<string> {
  const { blob, ext, contentType } = await compressImageFile(file, {
    maxSize: folder === 'teams' ? 320 : 400,
    quality: 0.82,
  });

  if (!isSupabaseConfigured || !supabase) {
    return blobToDataUrl(blob);
  }

  const path = `${folder}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage
    .from('tournament-media')
    .upload(path, blob, {
      contentType,
      cacheControl: '31536000',
      upsert: false,
    });
  if (error) throw error;

  const { data } = supabase.storage.from('tournament-media').getPublicUrl(path);
  return data.publicUrl;
}

export async function saveTeam(input: {
  id?: string;
  name: string;
  short_name: string;
  logo_url: string | null;
}): Promise<Team> {
  const cleanShort = input.short_name.trim().toUpperCase().slice(0, 5);
  const cleanName = input.name.trim();

  if (!isSupabaseConfigured || !supabase) {
    const db = loadDemoDb();
    if (input.id) {
      const idx = db.teams.findIndex((t) => t.id === input.id);
      if (idx === -1) throw new Error('Team not found');
      const updated: Team = {
        ...db.teams[idx],
        name: cleanName,
        short_name: cleanShort,
        logo_url: input.logo_url,
      };
      db.teams[idx] = updated;
      saveDemoDb(db);
      return updated;
    }
    const created: Team = {
      id: crypto.randomUUID(),
      name: cleanName,
      short_name: cleanShort,
      logo_url: input.logo_url,
      created_at: new Date().toISOString(),
    };
    db.teams.push(created);
    saveDemoDb(db);
    return created;
  }

  if (input.id) {
    const { data, error } = await supabase
      .from('teams')
      .update({
        name: cleanName,
        short_name: cleanShort,
        logo_url: input.logo_url,
      })
      .eq('id', input.id)
      .select()
      .single();
    if (error) throw error;
    return data as Team;
  }

  const { data, error } = await supabase
    .from('teams')
    .insert({
      name: cleanName,
      short_name: cleanShort,
      logo_url: input.logo_url,
    })
    .select()
    .single();
  if (error) throw error;
  return data as Team;
}

export async function deleteTeam(id: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    const db = loadDemoDb();
    const usedInMatch = db.matches.some((m) => m.team_a_id === id || m.team_b_id === id);
    if (usedInMatch) {
      throw new Error('This team has scheduled or completed matches. Delete those matches first.');
    }
    db.teams = db.teams.filter((t) => t.id !== id);
    db.players = db.players.filter((p) => p.team_id !== id);
    saveDemoDb(db);
    return;
  }

  const { error } = await supabase.from('teams').delete().eq('id', id);
  if (error) {
    if (error.code === '23503') {
      throw new Error('This team has scheduled or completed matches. Delete those matches first.');
    }
    throw error;
  }
}

export async function savePlayer(input: {
  id?: string;
  team_id: string;
  name: string;
  role: PlayerRole;
  is_captain: boolean;
  jersey_number: number | null;
  photo_url: string | null;
}): Promise<Player> {
  const payload = {
    team_id: input.team_id,
    name: input.name.trim(),
    role: input.role,
    is_captain: input.is_captain,
    jersey_number: input.jersey_number,
    photo_url: input.photo_url,
  };

  if (!isSupabaseConfigured || !supabase) {
    const db = loadDemoDb();
    if (payload.is_captain) {
      const existingCaptain = db.players.find(
        (p) => p.team_id === payload.team_id && p.is_captain && p.id !== input.id
      );
      if (existingCaptain) {
        throw new Error(
          `${existingCaptain.name} is already Captain. Uncheck Captain on ${existingCaptain.name} first to assign a new captain.`
        );
      }
    }
    if (input.id) {
      const idx = db.players.findIndex((p) => p.id === input.id);
      if (idx === -1) throw new Error('Player not found');
      const updated: Player = { ...db.players[idx], ...payload };
      db.players[idx] = updated;
      saveDemoDb(db);
      return updated;
    }
    const created: Player = {
      id: crypto.randomUUID(),
      ...payload,
      created_at: new Date().toISOString(),
    };
    db.players.push(created);
    saveDemoDb(db);
    return created;
  }

  if (payload.is_captain) {
    const { data: captains, error: capErr } = await supabase
      .from('players')
      .select('id, name')
      .eq('team_id', payload.team_id)
      .eq('is_captain', true);
    if (capErr) throw capErr;
    const otherCaptain = (captains ?? []).find((c) => c.id !== input.id);
    if (otherCaptain) {
      throw new Error(
        `${otherCaptain.name} is already Captain. Uncheck Captain on ${otherCaptain.name} first to assign a new captain.`
      );
    }
  }

  if (input.id) {
    const { data, error } = await supabase
      .from('players')
      .update(payload)
      .eq('id', input.id)
      .select()
      .single();
    if (error) throw error;
    return data as Player;
  }

  const { data, error } = await supabase
    .from('players')
    .insert(payload)
    .select()
    .single();
  if (error) throw error;
  return data as Player;
}

export async function deletePlayer(id: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    const db = loadDemoDb();
    db.players = db.players.filter((p) => p.id !== id);
    saveDemoDb(db);
    return;
  }
  const { error } = await supabase.from('players').delete().eq('id', id);
  if (error) throw error;
}

export async function createMatch(input: {
  match_number: number;
  title?: string;
  scheduled_at?: string | null;
  team_a_id: string;
  team_b_id: string;
  overs_limit: number;
}): Promise<Match> {
  const initial = emptyLiveState(input.overs_limit);

  if (!isSupabaseConfigured || !supabase) {
    const db = loadDemoDb();
    const now = new Date().toISOString();
    const created: Match = {
      id: crypto.randomUUID(),
      match_number: input.match_number,
      title: input.title?.trim() || null,
      scheduled_at: input.scheduled_at || null,
      team_a_id: input.team_a_id,
      team_b_id: input.team_b_id,
      overs_limit: input.overs_limit,
      status: 'upcoming',
      toss_winner_id: null,
      toss_decision: null,
      batting_first_id: null,
      winner_id: null,
      result_text: null,
      live_state: initial,
      created_at: now,
      updated_at: now,
    };
    db.matches.push(created);
    saveDemoDb(db, created.id);
    return created;
  }

  const { data, error } = await supabase
    .from('matches')
    .insert({
      match_number: input.match_number,
      title: input.title?.trim() || null,
      scheduled_at: input.scheduled_at || null,
      team_a_id: input.team_a_id,
      team_b_id: input.team_b_id,
      overs_limit: input.overs_limit,
      status: 'upcoming',
      live_state: initial,
    })
    .select()
    .single();
  if (error) throw error;
  return data as Match;
}

export async function deleteMatch(id: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    const db = loadDemoDb();
    db.matches = db.matches.filter((m) => m.id !== id);
    db.ball_events = db.ball_events.filter((b) => b.match_id !== id);
    saveDemoDb(db);
    return;
  }
  const { error } = await supabase.from('matches').delete().eq('id', id);
  if (error) throw error;
}

export async function commitMatchState(params: {
  matchId: string;
  expectedSeq: number;
  nextLiveState: LiveState;
  nextStatus: MatchStatus;
  tossWinnerId?: string | null;
  tossDecision?: TossDecision | null;
  battingFirstId?: string | null;
  winnerId?: string | null;
  resultText?: string | null;
}): Promise<Match> {
  if (!isSupabaseConfigured || !supabase) {
    const db = loadDemoDb();
    const idx = db.matches.findIndex((m) => m.id === params.matchId);
    if (idx === -1) throw new Error('Match not found');
    const cur = db.matches[idx];
    const currentSeq = cur.live_state?.seq ?? 0;
    if (currentSeq !== params.expectedSeq) {
      throw new Error(`STALE_STATE: expected ${params.expectedSeq}, actual ${currentSeq}`);
    }
    const updated: Match = {
      ...cur,
      live_state: params.nextLiveState,
      status: params.nextStatus,
      toss_winner_id: params.tossWinnerId ?? cur.toss_winner_id,
      toss_decision: params.tossDecision ?? cur.toss_decision,
      batting_first_id: params.battingFirstId ?? cur.batting_first_id,
      winner_id: params.winnerId !== undefined ? params.winnerId : cur.winner_id,
      result_text: params.resultText !== undefined ? params.resultText : cur.result_text,
      updated_at: new Date().toISOString(),
    };
    db.matches[idx] = updated;
    saveDemoDb(db, updated.id);
    return updated;
  }

  const { error } = await supabase.rpc('update_match_state', {
    p_match_id: params.matchId,
    p_expected_seq: params.expectedSeq,
    p_next_live_state: params.nextLiveState,
    p_status: params.nextStatus,
    p_toss_winner_id: params.tossWinnerId ?? null,
    p_toss_decision: params.tossDecision ?? null,
    p_batting_first_id: params.battingFirstId ?? null,
    p_winner_id: params.winnerId ?? null,
    p_result_text: params.resultText ?? null,
  });
  if (error) throw error;

  const fresh = await fetchMatchById(params.matchId);
  if (!fresh) throw new Error('Match disappeared after update');
  return fresh;
}

export async function commitBall(params: {
  matchId: string;
  clientBallId: string;
  expectedSeq: number;
  event: Omit<BallEvent, 'id' | 'match_id' | 'created_at' | 'client_ball_id'>;
  nextLiveState: LiveState;
  nextStatus: MatchStatus;
  winnerId: string | null;
  resultText: string | null;
}): Promise<Match> {
  if (!isSupabaseConfigured || !supabase) {
    const db = loadDemoDb();
    const idx = db.matches.findIndex((m) => m.id === params.matchId);
    if (idx === -1) throw new Error('Match not found');
    const cur = db.matches[idx];

    const already = db.ball_events.find(
      (b) => b.match_id === params.matchId && b.client_ball_id === params.clientBallId
    );
    if (already) return cur;

    const currentSeq = cur.live_state?.seq ?? 0;
    if (currentSeq !== params.expectedSeq) {
      throw new Error(`STALE_STATE: expected ${params.expectedSeq}, actual ${currentSeq}`);
    }

    const ballId = crypto.randomUUID();
    const now = new Date().toISOString();
    db.ball_events.push({
      id: ballId,
      match_id: params.matchId,
      client_ball_id: params.clientBallId,
      ...params.event,
      created_at: now,
    });
    db.undo_snapshots[ballId] = {
      prev_live_state: cur.live_state,
      prev_status: cur.status,
      prev_winner_id: cur.winner_id,
      prev_result_text: cur.result_text,
    };

    const updated: Match = {
      ...cur,
      live_state: params.nextLiveState,
      status: params.nextStatus,
      winner_id: params.winnerId,
      result_text: params.resultText,
      updated_at: now,
    };
    db.matches[idx] = updated;
    saveDemoDb(db, updated.id);
    return updated;
  }

  const { error } = await supabase.rpc('record_ball', {
    p_match_id: params.matchId,
    p_client_ball_id: params.clientBallId,
    p_expected_seq: params.expectedSeq,
    p_event: params.event,
    p_next_live_state: params.nextLiveState,
    p_next_status: params.nextStatus,
    p_winner_id: params.winnerId,
    p_result_text: params.resultText,
  });
  if (error) throw error;

  const fresh = await fetchMatchById(params.matchId);
  if (!fresh) throw new Error('Match disappeared after ball commit');
  return fresh;
}

export async function undoLastBall(matchId: string): Promise<{ ok: boolean; match: Match }> {
  if (!isSupabaseConfigured || !supabase) {
    const db = loadDemoDb();
    const idx = db.matches.findIndex((m) => m.id === matchId);
    if (idx === -1) throw new Error('Match not found');
    const cur = db.matches[idx];

    const matchBalls = db.ball_events
      .filter((b) => b.match_id === matchId)
      .sort((a, b) => a.seq - b.seq);
    const last = matchBalls[matchBalls.length - 1];
    if (!last) return { ok: false, match: cur };

    const snap = db.undo_snapshots[last.id];
    if (!snap) throw new Error('Undo snapshot missing');

    db.ball_events = db.ball_events.filter((b) => b.id !== last.id);
    delete db.undo_snapshots[last.id];

    const restored: Match = {
      ...cur,
      live_state: snap.prev_live_state,
      status: snap.prev_status,
      winner_id: snap.prev_winner_id,
      result_text: snap.prev_result_text,
      updated_at: new Date().toISOString(),
    };
    db.matches[idx] = restored;
    saveDemoDb(db, restored.id);
    return { ok: true, match: restored };
  }

  const { data, error } = await supabase.rpc('undo_last_ball', {
    p_match_id: matchId,
  });
  if (error) throw error;

  const fresh = await fetchMatchById(matchId);
  if (!fresh) throw new Error('Match disappeared after undo');
  return { ok: Boolean(data?.ok), match: fresh };
}

export function resetDemoData(): void {
  const seeded = createInitialDemoDatabase();
  saveDemoDb(seeded);
}
