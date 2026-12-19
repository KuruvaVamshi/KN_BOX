import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  CheckCircle2,
  CloudOff,
  Coins,
  Flag,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import {
  applyBall,
  calcEconomy,
  calcRunRate,
  endCurrentInnings,
  formatOvers,
  getActiveInnings,
  getMatchHeadline,
  selectNextBatsman,
  selectNextBowler,
  startInnings2,
  startMatchInnings1,
  swapStrike,
} from '../../engine/cricket';
import {
  enqueueBallOp,
  flushPendingBallOps,
  loadPendingOps,
  popLastPendingOpForMatch,
} from '../../services/ballQueue';
import {
  commitMatchState,
  fetchMatchById,
  fetchTournamentBundle,
  undoLastBall,
} from '../../services/tournamentStore';
import type {
  BallInput,
  DismissalType,
  LiveState,
  Match,
  MatchStatus,
  Player,
  Team,
  TossDecision,
} from '../../types/tournament';
import { PlayerAvatar, TeamAvatar } from '../../components/Avatars';
import { BallPill } from '../../components/BallPill';
import { FullScorecard } from '../../components/FullScorecard';
import {
  alertCoinFlip,
  alertError,
  alertSuccess,
  alertTrophy,
  alertWarning,
  confirmAction,
  toastSuccess,
} from '../../utils/sweetAlert';

const DISMISSALS: DismissalType[] = [
  'Bowled',
  'Caught',
  'Run Out',
  'Stumped',
  'LBW',
  'Hit Wicket',
  'Retired',
];

export function LiveScorerPage() {
  const { id } = useParams<{ id: string }>();
  const [match, setMatch] = useState<Match | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Network/Queue Sync status
  const [syncState, setSyncState] = useState<
    'saved' | 'saving' | 'offline_queued' | 'stale'
  >('saved');
  const [pendingCount, setPendingCount] = useState(0);

  // Toss & Openers setup state (Innings 1) — explicitly empty so admin chooses intentionally
  const [tossWinnerId, setTossWinnerId] = useState('');
  const [tossDecision, setTossDecision] = useState<TossDecision | ''>('');
  const [openStrikerId, setOpenStrikerId] = useState('');
  const [openNonStrikerId, setOpenNonStrikerId] = useState('');
  const [openBowlerId, setOpenBowlerId] = useState('');

  // Innings 2 openers setup state
  const [inn2StrikerId, setInn2StrikerId] = useState('');
  const [inn2NonStrikerId, setInn2NonStrikerId] = useState('');
  const [inn2BowlerId, setInn2BowlerId] = useState('');

  // Scoring sheets/modals
  const [wideSheetOpen, setWideSheetOpen] = useState(false);
  const [noBallSheetOpen, setNoBallSheetOpen] = useState(false);
  const [wicketModalOpen, setWicketModalOpen] = useState(false);
  const [dismissalType, setDismissalType] = useState<DismissalType>('Bowled');
  const [dismissedId, setDismissedId] = useState<string>('');
  const [wicketRuns, setWicketRuns] = useState<number>(0);

  const flushingRef = useRef(false);

  const loadData = useCallback(async () => {
    if (!id) return;
    try {
      setError(null);
      const [m, bundle] = await Promise.all([
        fetchMatchById(id),
        fetchTournamentBundle(),
      ]);
      setTeams(bundle.teams);
      setPlayers(bundle.players);

      if (m) {
        const queued = loadPendingOps(m.id);
        setPendingCount(queued.length);
        if (queued.length > 0) {
          // Restore latest queued optimistic state across page reload
          const tail = queued[queued.length - 1];
          setMatch({
            ...m,
            live_state: tail.nextLiveState,
            status: tail.nextStatus,
            winner_id: tail.winnerId,
            result_text: tail.resultText,
          });
          setSyncState('offline_queued');
        } else {
          setMatch(m);
        }
      } else {
        setMatch(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load match');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Queue flusher on mount, online event, and periodic 3s retry
  const runFlush = useCallback(async () => {
    if (!id || flushingRef.current) return;
    const queued = loadPendingOps(id);
    if (queued.length === 0) {
      setPendingCount(0);
      return;
    }

    flushingRef.current = true;
    setSyncState('saving');
    try {
      const res = await flushPendingBallOps(id);
      setPendingCount(res.remainingCount);
      if (res.staleError) {
        setSyncState('stale');
        setError('Match was updated from another device. Reloaded latest score.');
        await loadData();
      } else if (res.networkError) {
        setSyncState('offline_queued');
      } else {
        setSyncState('saved');
        if (res.latestMatch && res.remainingCount === 0) {
          setMatch(res.latestMatch);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      flushingRef.current = false;
    }
  }, [id, loadData]);

  useEffect(() => {
    runFlush();
    const onOnline = () => runFlush();
    window.addEventListener('online', onOnline);
    const timer = window.setInterval(runFlush, 3000);
    return () => {
      window.removeEventListener('online', onOnline);
      window.clearInterval(timer);
    };
  }, [runFlush]);

  const teamMap = useMemo(
    () => Object.fromEntries(teams.map((t) => [t.id, t])),
    [teams]
  );
  const playerMap = useMemo(
    () => Object.fromEntries(players.map((p) => [p.id, p])),
    [players]
  );
  const playersByTeam = useMemo(() => {
    const map: Record<string, Player[]> = {};
    for (const p of players) {
      if (!map[p.team_id]) map[p.team_id] = [];
      map[p.team_id].push(p);
    }
    return map;
  }, [players]);

  const tossBattingFirstId = useMemo(() => {
    if (!match || !tossWinnerId || !tossDecision) return '';
    const other =
      tossWinnerId === match.team_a_id ? match.team_b_id : match.team_a_id;
    return tossDecision === 'bat' ? tossWinnerId : other;
  }, [match, tossWinnerId, tossDecision]);

  const tossBowlingFirstId = useMemo(() => {
    if (!match || !tossBattingFirstId) return '';
    return tossBattingFirstId === match.team_a_id
      ? match.team_b_id
      : match.team_a_id;
  }, [match, tossBattingFirstId]);

  // Reset openers whenever batting/bowling team changes in setup (require deliberate pick)
  useEffect(() => {
    setOpenStrikerId('');
    setOpenNonStrikerId('');
    setOpenBowlerId('');
  }, [tossBattingFirstId, tossBowlingFirstId]);

  // Reset innings 2 selectors on innings break
  useEffect(() => {
    if (match?.live_state?.phase !== 'innings_break') return;
    setInn2StrikerId('');
    setInn2NonStrikerId('');
    setInn2BowlerId('');
  }, [match?.live_state?.phase]);

  if (loading) {
    return <div className="h-56 rounded-2xl bg-[#0E1813] animate-pulse" />;
  }

  if (!match) {
    return (
      <div className="rounded-2xl border border-white/10 bg-[#0E1813] p-6 text-center">
        <p className="text-sm text-slate-300">Match not found.</p>
        <Link to="/admin/matches" className="mt-3 inline-block text-xs text-emerald-400">
          Back to Matches
        </Link>
      </div>
    );
  }

  const teamA = teamMap[match.team_a_id];
  const teamB = teamMap[match.team_b_id];
  const ls = match.live_state;
  const activeInn = getActiveInnings(ls);

  const getTeamsInfo = (battingTeamId: string) => ({
    teamAId: match.team_a_id,
    teamAName: teamA?.name ?? 'Team A',
    teamBId: match.team_b_id,
    teamBName: teamB?.name ?? 'Team B',
    battingSquadSize: (playersByTeam[battingTeamId] ?? []).length || 6,
  });

  const applyNonBallTransition = async (params: {
    nextLiveState: LiveState;
    nextStatus: MatchStatus;
    tossWinnerId?: string | null;
    tossDecision?: TossDecision | null;
    battingFirstId?: string | null;
    winnerId?: string | null;
    resultText?: string | null;
  }) => {
    setBusy(true);
    setError(null);
    setSyncState('saving');
    try {
      // Flush any offline queued balls first so seq matches server
      const flushRes = await flushPendingBallOps(match.id);
      if (flushRes.networkError) {
        setSyncState('offline_queued');
        throw new Error('You are offline — waiting for pending balls to sync before changing phase/player.');
      }
      const updated = await commitMatchState({
        matchId: match.id,
        expectedSeq: ls.seq,
        nextLiveState: params.nextLiveState,
        nextStatus: params.nextStatus,
        tossWinnerId: params.tossWinnerId,
        tossDecision: params.tossDecision,
        battingFirstId: params.battingFirstId,
        winnerId: params.winnerId,
        resultText: params.resultText,
      });
      setMatch(updated);
      setSyncState('saved');
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Update failed';
      setError(msg);
      alertError('Action Failed', msg);
      setSyncState('saved');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleFlipCoin = async () => {
    if (!teamA || !teamB) return;
    const isHeads = Math.random() < 0.5;
    const winner = isHeads ? teamA : teamB;
    setTossWinnerId(winner.id);
    await alertCoinFlip(winner.name, isHeads ? 'HEADS' : 'TAILS');
  };

  const handleStartMatch1 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tossWinnerId || !tossDecision) {
      await alertWarning(
        'Complete the Toss First',
        'Please select which team won the toss and whether they chose to Bat or Bowl.'
      );
      return;
    }
    if (!openStrikerId || !openBowlerId) {
      await alertWarning(
        'Select Opening Players',
        'Please pick the opening Striker and Opening Bowler.'
      );
      return;
    }
    if (openNonStrikerId && openStrikerId === openNonStrikerId) {
      await alertWarning(
        'Invalid Lineup',
        'Striker and Non-Striker must be two different players.'
      );
      return;
    }
    const nextLive = startMatchInnings1({
      prevState: ls,
      oversLimit: match.overs_limit,
      battingTeamId: tossBattingFirstId,
      bowlingTeamId: tossBowlingFirstId,
      strikerId: openStrikerId,
      nonStrikerId: openNonStrikerId || null,
      bowlerId: openBowlerId,
    });
    const ok = await applyNonBallTransition({
      nextLiveState: nextLive,
      nextStatus: 'live',
      tossWinnerId,
      tossDecision,
      battingFirstId: tossBattingFirstId,
      winnerId: null,
      resultText: null,
    });
    if (ok) {
      toastSuccess(
        `Match Live! ${teamMap[tossWinnerId]?.short_name ?? 'Toss winner'} chose to ${tossDecision}`
      );
    }
  };

  const handleStartInnings2 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inn2StrikerId || !inn2BowlerId) {
      await alertWarning(
        'Select 2nd Innings Openers',
        'Please select the opening Striker and Opening Bowler.'
      );
      return;
    }
    if (inn2NonStrikerId && inn2StrikerId === inn2NonStrikerId) {
      await alertWarning(
        'Invalid Lineup',
        'Striker and Non-Striker must be two different players.'
      );
      return;
    }
    const nextLive = startInnings2({
      prevState: ls,
      strikerId: inn2StrikerId,
      nonStrikerId: inn2NonStrikerId || null,
      bowlerId: inn2BowlerId,
    });
    const ok = await applyNonBallTransition({
      nextLiveState: nextLive,
      nextStatus: 'live',
    });
    if (ok) toastSuccess('2nd Innings Started!');
  };

  const handleScoreBall = (input: BallInput) => {
    if (!activeInn) return;
    setError(null);
    setWideSheetOpen(false);
    setNoBallSheetOpen(false);
    setWicketModalOpen(false);

    try {
      const res = applyBall(ls, input, getTeamsInfo(activeInn.batting_team_id));
      const clientBallId = crypto.randomUUID();
      enqueueBallOp({
        matchId: match.id,
        clientBallId,
        expectedSeq: ls.seq,
        event: res.event,
        prevLiveState: ls,
        prevStatus: match.status,
        prevWinnerId: match.winner_id,
        prevResultText: match.result_text,
        nextLiveState: res.nextState,
        nextStatus: res.nextStatus,
        winnerId: res.winnerId,
        resultText: res.resultText,
        createdAt: Date.now(),
      });
      setPendingCount((c) => c + 1);
      setMatch((prev) =>
        prev
          ? {
              ...prev,
              live_state: res.nextState,
              status: res.nextStatus,
              winner_id: res.winnerId,
              result_text: res.resultText,
            }
          : prev
      );
      runFlush();

      if (res.nextStatus === 'completed') {
        alertTrophy('Match Complete!', res.resultText ?? 'Match finished');
      } else if (res.nextState.phase === 'innings_break') {
        alertSuccess(
          '1st Innings Complete!',
          `Target set: ${res.nextState.target} runs in ${match.overs_limit} overs.`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not record ball';
      setError(msg);
      alertError('Scoring Error', msg);
    }
  };

  const handleUndo = async () => {
    setBusy(true);
    setError(null);
    try {
      const pendingBefore = loadPendingOps(match.id);
      if (pendingBefore.length > 0) {
        await runFlush();
      }
      const stillPending = loadPendingOps(match.id);
      if (stillPending.length > 0) {
        const popped = popLastPendingOpForMatch(match.id);
        if (popped) {
          setPendingCount(stillPending.length - 1);
          setMatch((prev) =>
            prev
              ? {
                  ...prev,
                  live_state: popped.prevLiveState,
                  status: popped.prevStatus,
                  winner_id: popped.prevWinnerId,
                  result_text: popped.prevResultText,
                }
              : prev
          );
          toastSuccess('Last ball undone');
          return;
        }
      }
      const res = await undoLastBall(match.id);
      if (!res.ok) {
        await alertWarning('Nothing to Undo', 'No recorded balls left in this match.');
      } else {
        toastSuccess('Last ball undone');
      }
      setMatch(res.match);
      setSyncState('saved');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Undo failed';
      setError(msg);
      alertError('Undo Failed', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleEndInningsManual = async () => {
    if (!activeInn) return;
    const isInn1 = ls.current_innings === 1;
    const okConfirm = await confirmAction({
      title: isInn1 ? 'End 1st Innings?' : 'End Match Now?',
      text: isInn1
        ? 'Move to Innings Break and set the target for the chasing team?'
        : 'Finalize the 2nd innings and declare the match result?',
      confirmText: isInn1 ? 'End 1st Innings' : 'Complete Match',
      danger: true,
    });
    if (!okConfirm) return;
    const outcome = endCurrentInnings(ls, getTeamsInfo(activeInn.batting_team_id));
    const ok = await applyNonBallTransition({
      nextLiveState: outcome.nextState,
      nextStatus: outcome.nextStatus,
      winnerId: outcome.winnerId,
      resultText: outcome.resultText,
    });
    if (ok) {
      if (outcome.nextStatus === 'completed') {
        await alertTrophy('Match Complete!', outcome.resultText ?? 'Match completed');
      } else {
        await alertSuccess(
          '1st Innings Ended',
          `Target set: ${outcome.nextState.target} runs.`
        );
      }
    }
  };

  // Squads for active innings
  const activeBatSquad = activeInn ? playersByTeam[activeInn.batting_team_id] ?? [] : [];
  const activeBowlSquad = activeInn ? playersByTeam[activeInn.bowling_team_id] ?? [] : [];
  const remainingBatters = activeInn
    ? activeBatSquad.filter(
        (p) =>
          p.id !== activeInn.striker_id &&
          p.id !== activeInn.non_striker_id &&
          !activeInn.batters[p.id]?.is_out
      )
    : [];

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/admin/matches"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" /> Matches
        </Link>

        {/* Sync badge */}
        <div className="flex items-center gap-2">
          {syncState === 'saved' && pendingCount === 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" /> Saved
            </span>
          )}
          {syncState === 'saving' && (
            <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-300">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Syncing...
            </span>
          )}
          {(syncState === 'offline_queued' || pendingCount > 0) && (
            <button
              type="button"
              onClick={runFlush}
              className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-200"
            >
              <CloudOff className="h-3.5 w-3.5" /> Offline Queue ({pendingCount}) · Retry
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-lg font-extrabold text-white">
          {getMatchHeadline(match, teamA?.short_name ?? 'A', teamB?.short_name ?? 'B')}
        </h1>
        <span className="font-mono text-xs text-slate-400">
          {match.overs_limit} Overs
        </span>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* PHASE: NOT STARTED -> GUIDED TOSS & OPENERS */}
      {(ls?.phase ?? 'not_started') === 'not_started' && (
        <form
          onSubmit={handleStartMatch1}
          className="space-y-5 rounded-2xl border border-emerald-400/30 bg-[#0E1813] p-4 sm:p-5 shadow-xl"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                Step 1 of 2 · Pre-Match Toss
              </span>
              <h2 className="font-display text-lg font-extrabold text-white">
                Who Won the Toss?
              </h2>
            </div>
            <button
              type="button"
              onClick={handleFlipCoin}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/45 bg-amber-400/15 px-3 py-2 text-xs font-bold text-amber-200 tap-feedback hover:bg-amber-400/25"
            >
              <Coins className="h-4 w-4 text-amber-300" />
              Flip Coin
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                1. Toss Winner *
              </label>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {[teamA, teamB].map((t) =>
                  t ? (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTossWinnerId(t.id)}
                      className={`flex items-center gap-2 rounded-xl border p-2.5 text-left tap-feedback transition-colors ${
                        tossWinnerId === t.id
                          ? 'border-amber-300 bg-emerald-500/25 text-white ring-2 ring-emerald-400/30'
                          : 'border-white/10 bg-[#070D0A] text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <TeamAvatar
                        name={t.name}
                        shortName={t.short_name}
                        logoUrl={t.logo_url}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-extrabold">{t.name}</div>
                        <div className="font-mono text-[10px] text-emerald-300">
                          {t.short_name}
                        </div>
                      </div>
                    </button>
                  ) : null
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300">
                2. {tossWinnerId ? `${teamMap[tossWinnerId]?.short_name} Elected To *` : 'Elected To *'}
              </label>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'bat', label: '🏏 BAT FIRST' },
                    { id: 'bowl', label: '🥎 BOWL FIRST' },
                  ] as const
                ).map((dec) => (
                  <button
                    key={dec.id}
                    type="button"
                    disabled={!tossWinnerId}
                    onClick={() => setTossDecision(dec.id)}
                    className={`rounded-xl border px-3 py-3 text-xs font-extrabold uppercase tap-feedback disabled:opacity-40 ${
                      tossDecision === dec.id
                        ? 'border-amber-300 bg-amber-400/25 text-amber-100 ring-2 ring-amber-300/30'
                        : 'border-white/10 bg-[#070D0A] text-slate-300 hover:border-white/25'
                    }`}
                  >
                    {dec.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {!tossBattingFirstId ? (
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-200">
              Select the <strong>Toss Winner</strong> and <strong>Bat / Bowl choice</strong> above to pick opening batsmen and bowler.
            </div>
          ) : (
            <div className="space-y-4 border-t border-white/10 pt-4 animate-fade-up">
              <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3.5 py-2.5 text-xs text-emerald-100">
                <strong>Toss:</strong> {teamMap[tossWinnerId]?.name} won & elected to{' '}
                <strong>{tossDecision}</strong> · Batting First:{' '}
                <strong className="text-amber-300">{teamMap[tossBattingFirstId]?.name}</strong> vs
                Bowling:{' '}
                <strong className="text-sky-300">{teamMap[tossBowlingFirstId]?.name}</strong>
              </div>

              {((playersByTeam[tossBattingFirstId] ?? []).length === 0 ||
                (playersByTeam[tossBowlingFirstId] ?? []).length === 0) && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200">
                  One or both teams have no players yet.{' '}
                  <Link to="/admin/teams" className="font-bold underline">
                    Add players in Teams & Players
                  </Link>{' '}
                  before starting the match.
                </div>
              )}

              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                  Step 2 of 2 · Opening Lineup
                </span>
                <div className="mt-2 grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300">
                      Striker ({teamMap[tossBattingFirstId]?.short_name}) *
                    </label>
                    <select
                      value={openStrikerId}
                      onChange={(e) => setOpenStrikerId(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2.5 text-sm text-white"
                    >
                      <option value="">Select Striker</option>
                      {(playersByTeam[tossBattingFirstId] ?? []).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.role})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300">
                      Non-Striker ({teamMap[tossBattingFirstId]?.short_name})
                    </label>
                    <select
                      value={openNonStrikerId}
                      onChange={(e) => setOpenNonStrikerId(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2.5 text-sm text-white"
                    >
                      <option value="">Select Non-Striker</option>
                      {(playersByTeam[tossBattingFirstId] ?? []).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.role})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300">
                      Opening Bowler ({teamMap[tossBowlingFirstId]?.short_name}) *
                    </label>
                    <select
                      value={openBowlerId}
                      onChange={(e) => setOpenBowlerId(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2.5 text-sm text-white"
                    >
                      <option value="">Select Bowler</option>
                      {(playersByTeam[tossBowlingFirstId] ?? []).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.role})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-extrabold text-black tap-feedback hover:bg-emerald-400 disabled:opacity-60"
              >
                {busy ? 'Starting...' : 'Start Match & 1st Innings'}
              </button>
            </div>
          )}
        </form>
      )}

      {/* PHASE: INNINGS BREAK */}
      {ls.phase === 'innings_break' && ls.innings1 && (
        <div className="space-y-4 rounded-2xl border border-amber-500/30 bg-[#0E1813] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                Innings Break
              </span>
              <h2 className="font-display text-xl font-extrabold text-white">
                {teamMap[ls.innings1.batting_team_id]?.name}: {ls.innings1.runs}/
                {ls.innings1.wickets} ({formatOvers(ls.innings1.legal_balls)} ov)
              </h2>
              <p className="text-xs text-emerald-300 font-semibold mt-0.5">
                Target for {teamMap[ls.innings1.bowling_team_id]?.name}: {ls.target} runs in{' '}
                {match.overs_limit} overs
              </p>
            </div>
            <button
              type="button"
              onClick={handleUndo}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white hover:bg-white/10"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Undo Last Ball
            </button>
          </div>

          <form onSubmit={handleStartInnings2} className="space-y-3 border-t border-white/10 pt-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              2nd Innings Openers ({teamMap[ls.innings1.bowling_team_id]?.short_name} Chasing)
            </h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <select
                required
                value={inn2StrikerId}
                onChange={(e) => setInn2StrikerId(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2.5 text-sm text-white"
              >
                <option value="">Striker *</option>
                {(playersByTeam[ls.innings1.bowling_team_id] ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                value={inn2NonStrikerId}
                onChange={(e) => setInn2NonStrikerId(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2.5 text-sm text-white"
              >
                <option value="">Non-Striker</option>
                {(playersByTeam[ls.innings1.bowling_team_id] ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                required
                value={inn2BowlerId}
                onChange={(e) => setInn2BowlerId(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2.5 text-sm text-white"
              >
                <option value="">Opening Bowler *</option>
                {(playersByTeam[ls.innings1.batting_team_id] ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-black tap-feedback hover:bg-emerald-400"
            >
              {busy ? 'Starting...' : 'Start 2nd Innings'}
            </button>
          </form>
        </div>
      )}

      {/* PHASE: COMPLETED */}
      {ls.phase === 'completed' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                Match Completed
              </div>
              <div className="font-display text-xl font-extrabold text-white">
                {match.result_text || 'Match Complete'}
              </div>
            </div>
            <button
              type="button"
              onClick={handleUndo}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#070D0A] px-3 py-2 text-xs font-semibold text-white hover:bg-white/10"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Undo Last Ball
            </button>
          </div>
          {ls.innings2 && (
            <FullScorecard
              innings={ls.innings2}
              teamMap={teamMap}
              playerMap={playerMap}
              oversLimit={match.overs_limit}
            />
          )}
          {ls.innings1 && (
            <FullScorecard
              innings={ls.innings1}
              teamMap={teamMap}
              playerMap={playerMap}
              oversLimit={match.overs_limit}
            />
          )}
        </div>
      )}

      {/* PHASE: LIVE PLAYING CONSOLE */}
      {ls.phase === 'playing' && activeInn && (
        <div className="space-y-3">
          {/* Live Score Banner */}
          <div className="rounded-2xl border border-emerald-500/30 bg-[#0E1813] p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                  {teamMap[activeInn.batting_team_id]?.name} · Inn {ls.current_innings}
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="font-display text-4xl font-extrabold tabular-nums text-white">
                    {activeInn.runs}/{activeInn.wickets}
                  </span>
                  <span className="font-mono text-sm tabular-nums text-slate-300">
                    ({formatOvers(activeInn.legal_balls)}/{match.overs_limit} ov)
                  </span>
                </div>
              </div>

              <div className="text-right font-mono text-xs tabular-nums">
                <div className="text-emerald-300 font-bold">
                  CRR {calcRunRate(activeInn.runs, activeInn.legal_balls)}
                </div>
                {ls.current_innings === 2 && ls.target !== null && (
                  <div className="mt-0.5 text-amber-300 font-bold">
                    Need {Math.max(0, ls.target - activeInn.runs)} off{' '}
                    {Math.max(0, match.overs_limit * 6 - activeInn.legal_balls)}b
                  </div>
                )}
                <div className="mt-0.5 text-slate-400">
                  Ext: {activeInn.extras.total}
                </div>
              </div>
            </div>

            {/* This over pills */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-2.5">
              <span className="text-[11px] font-semibold text-slate-400 mr-1">
                Over:
              </span>
              {activeInn.current_over_balls.length > 0 ? (
                activeInn.current_over_balls.map((b, i) => (
                  <BallPill key={`${ls.seq}-${i}`} ball={b} compact />
                ))
              ) : (
                <span className="text-xs text-slate-500">New over</span>
              )}
            </div>
          </div>

          {/* Crease + Bowler Strip */}
          <div className="rounded-2xl border border-white/10 bg-[#0E1813] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="grid flex-1 grid-cols-2 gap-2">
                {[
                  { id: activeInn.striker_id, striker: true },
                  { id: activeInn.non_striker_id, striker: false },
                ].map((slot, i) => {
                  const stat = slot.id ? activeInn.batters[slot.id] : null;
                  const p = slot.id ? playerMap[slot.id] : null;
                  return (
                    <div
                      key={slot.id ?? i}
                      className={`flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs ${
                        slot.striker
                          ? 'border border-emerald-500/40 bg-emerald-500/10'
                          : 'border border-white/5 bg-[#070D0A]/60'
                      }`}
                    >
                      {p && (
                        <PlayerAvatar
                          name={p.name}
                          photoUrl={p.photo_url}
                          isCaptain={p.is_captain}
                          size="sm"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-bold text-white">
                          {p ? p.name : '—'}
                          {slot.striker && p && (
                            <span className="ml-1 text-emerald-400">*</span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-slate-300 tabular-nums">
                          {stat ? `${stat.runs} (${stat.balls})` : 'Waiting'}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={busy || !activeInn.striker_id || !activeInn.non_striker_id}
                onClick={() =>
                  applyNonBallTransition({
                    nextLiveState: swapStrike(ls),
                    nextStatus: 'live',
                  })
                }
                className="shrink-0 flex flex-col items-center justify-center rounded-xl border border-white/10 bg-white/5 px-2.5 py-2 text-[10px] font-semibold text-slate-200 tap-feedback hover:bg-white/10 disabled:opacity-40"
                title="Swap Striker / Non-Striker"
              >
                <ArrowLeftRight className="h-4 w-4 text-emerald-400" />
                Swap
              </button>
            </div>

            {activeInn.bowler_id && activeInn.bowlers[activeInn.bowler_id] && (
              <div className="flex items-center justify-between rounded-xl border border-white/5 bg-[#070D0A]/70 px-3 py-2 text-xs">
                <div>
                  <span className="text-slate-400">Bowler: </span>
                  <span className="font-bold text-white">
                    {playerMap[activeInn.bowler_id]?.name ?? 'Bowler'}
                  </span>
                </div>
                <div className="font-mono tabular-nums text-emerald-300">
                  {formatOvers(activeInn.bowlers[activeInn.bowler_id].legal_balls)} ov ·{' '}
                  {activeInn.bowlers[activeInn.bowler_id].wickets}-
                  {activeInn.bowlers[activeInn.bowler_id].runs} · Econ{' '}
                  {calcEconomy(
                    activeInn.bowlers[activeInn.bowler_id].runs,
                    activeInn.bowlers[activeInn.bowler_id].legal_balls
                  )}
                </div>
              </div>
            )}
          </div>

          {/* NEXT BATSMAN PROMPT */}
          {activeInn.needs_next_batsman ? (
            <div className="rounded-2xl border border-rose-500/40 bg-[#150E11] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-rose-300">
                    Wicket Down — Select Next Batsman
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Choose incoming batter or continue solo / end innings.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={busy}
                  className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Undo
                </button>
              </div>

              {remainingBatters.length > 0 ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {remainingBatters.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        applyNonBallTransition({
                          nextLiveState: selectNextBatsman(ls, p.id),
                          nextStatus: 'live',
                        })
                      }
                      className="flex items-center justify-between rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2.5 text-left text-xs font-bold text-white tap-feedback hover:border-emerald-400/50"
                    >
                      <span>{p.name}</span>
                      <span className="text-[10px] font-medium text-emerald-400">
                        {p.role}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-amber-200">
                  No unused squad batters left!
                </p>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                {(activeInn.striker_id || activeInn.non_striker_id) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      applyNonBallTransition({
                        nextLiveState: selectNextBatsman(ls, null),
                        nextStatus: 'live',
                      })
                    }
                    className="rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-200"
                  >
                    Continue Solo (Last Man Batting)
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleEndInningsManual}
                  className="rounded-xl bg-rose-500 px-3 py-2 text-xs font-bold text-white"
                >
                  End Innings (All Out)
                </button>
              </div>
            </div>
          ) : activeInn.needs_next_bowler ? (
            /* NEXT BOWLER PROMPT */
            <div className="rounded-2xl border border-amber-500/40 bg-[#14120B] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-amber-300">
                    Over Completed — Pick Next Bowler
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Select who bowls Over {Math.floor(activeInn.legal_balls / 6) + 1}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={busy}
                  className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Undo
                </button>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                {activeBowlSquad.map((p) => {
                  const bw = activeInn.bowlers[p.id];
                  const isPrevBowler = activeInn.last_bowler_id === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        applyNonBallTransition({
                          nextLiveState: selectNextBowler(ls, p.id),
                          nextStatus: 'live',
                        })
                      }
                      className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs tap-feedback ${
                        isPrevBowler
                          ? 'border-amber-500/30 bg-amber-500/5 text-slate-300'
                          : 'border-white/10 bg-[#070D0A] text-white hover:border-emerald-400/50'
                      }`}
                    >
                      <div>
                        <div className="font-bold">{p.name}</div>
                        <div className="text-[10px] text-slate-400">
                          {isPrevBowler ? 'Bowled previous over' : p.role}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-emerald-300 tabular-nums">
                        {bw ? `${formatOvers(bw.legal_balls)}ov · ${bw.wickets}-${bw.runs}` : '0.0 ov'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            /* THUMB-FRIENDLY SCORING KEYPAD */
            <div className="space-y-2.5 rounded-2xl border border-white/10 bg-[#0E1813] p-3.5">
              {/* Runs row 1 */}
              <div className="grid grid-cols-4 gap-2">
                {[0, 1, 2, 3].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => handleScoreBall({ runsBat: r })}
                    className="h-14 rounded-xl border border-white/15 bg-[#132119] font-display text-xl font-extrabold text-white tap-feedback hover:border-emerald-400/50"
                  >
                    {r}
                  </button>
                ))}
              </div>

              {/* Runs row 2 + Undo */}
              <div className="grid grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => handleScoreBall({ runsBat: 4 })}
                  className="h-14 rounded-xl border border-emerald-400/40 bg-emerald-500/20 font-display text-xl font-extrabold text-emerald-200 tap-feedback hover:bg-emerald-500/30"
                >
                  4
                </button>
                <button
                  type="button"
                  onClick={() => handleScoreBall({ runsBat: 6 })}
                  className="h-14 rounded-xl border border-amber-400/45 bg-amber-500/20 font-display text-xl font-extrabold text-amber-200 tap-feedback hover:bg-amber-500/30"
                >
                  6
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNoBallSheetOpen(false);
                    setWideSheetOpen((v) => !v);
                  }}
                  className="h-14 rounded-xl border border-sky-400/40 bg-sky-500/15 font-display text-sm font-extrabold text-sky-200 tap-feedback"
                >
                  WD
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWideSheetOpen(false);
                    setNoBallSheetOpen((v) => !v);
                  }}
                  className="h-14 rounded-xl border border-orange-400/40 bg-orange-500/15 font-display text-sm font-extrabold text-orange-200 tap-feedback"
                >
                  NB
                </button>
              </div>

              {/* Wide Quick Sheet */}
              {wideSheetOpen && (
                <div className="rounded-xl border border-sky-500/30 bg-[#070D0A] p-3 space-y-2 animate-fade-up">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                    Wide Ball (+1 extra + any runs run)
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {[0, 1, 2, 3, 4].map((extra) => (
                      <button
                        key={extra}
                        type="button"
                        onClick={() =>
                          handleScoreBall({ extraType: 'wide', wideExtraRuns: extra })
                        }
                        className="rounded-lg border border-sky-400/30 bg-sky-500/15 py-2.5 font-mono text-xs font-bold text-sky-200 tap-feedback"
                      >
                        {extra === 0 ? 'WD (1)' : `WD+${extra}`}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* No Ball Quick Sheet */}
              {noBallSheetOpen && (
                <div className="rounded-xl border border-orange-500/30 bg-[#070D0A] p-3 space-y-2 animate-fade-up">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-orange-300">
                    No Ball (+1 extra + runs off bat)
                  </div>
                  <div className="grid grid-cols-6 gap-1.5">
                    {[0, 1, 2, 3, 4, 6].map((bat) => (
                      <button
                        key={bat}
                        type="button"
                        onClick={() =>
                          handleScoreBall({ extraType: 'noball', runsBat: bat })
                        }
                        className="rounded-lg border border-orange-400/30 bg-orange-500/15 py-2.5 font-mono text-xs font-bold text-orange-200 tap-feedback"
                      >
                        {bat === 0 ? 'NB' : `NB+${bat}`}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Wicket + Undo + End Controls */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setDismissalType('Bowled');
                    setDismissedId(activeInn.striker_id ?? '');
                    setWicketRuns(0);
                    setWicketModalOpen(true);
                  }}
                  className="flex h-13 items-center justify-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-500/20 font-display text-sm font-extrabold text-rose-200 tap-feedback hover:bg-rose-500/30"
                >
                  <AlertTriangle className="h-4 w-4" /> WICKET
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleUndo}
                  className="flex h-13 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 font-display text-sm font-bold text-white tap-feedback hover:bg-white/10 disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" /> Undo Last Ball
                </button>
              </div>

              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleEndInningsManual}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2 text-xs font-semibold text-slate-300 hover:border-rose-400/40 hover:text-rose-200"
                >
                  <Flag className="h-3.5 w-3.5" />
                  {ls.current_innings === 1 ? 'End 1st Innings' : 'End Match'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Wicket Modal */}
      {wicketModalOpen && activeInn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-rose-500/30 bg-[#0E1813] p-5 space-y-4 shadow-2xl animate-fade-up">
            <h3 className="font-display text-lg font-extrabold text-rose-200">
              Record Wicket
            </h3>

            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Dismissal Type
              </label>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                {DISMISSALS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDismissalType(d)}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-semibold ${
                      dismissalType === d
                        ? 'border-rose-400 bg-rose-500/25 text-rose-100'
                        : 'border-white/10 bg-[#070D0A] text-slate-300'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Batter Out
              </label>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                {[activeInn.striker_id, activeInn.non_striker_id]
                  .filter(Boolean)
                  .map((pid) => (
                    <button
                      key={pid!}
                      type="button"
                      onClick={() => setDismissedId(pid!)}
                      className={`rounded-lg border px-2.5 py-2 text-xs font-bold truncate ${
                        dismissedId === pid
                          ? 'border-rose-400 bg-rose-500/20 text-white'
                          : 'border-white/10 bg-[#070D0A] text-slate-300'
                      }`}
                    >
                      {playerMap[pid!]?.name ?? 'Batter'}
                    </button>
                  ))}
              </div>
            </div>

            {dismissalType === 'Run Out' && (
              <div>
                <label className="block text-xs font-semibold text-slate-300">
                  Runs Completed Before Run Out
                </label>
                <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                  {[0, 1, 2, 3].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setWicketRuns(r)}
                      className={`rounded-lg border py-2 font-mono text-xs font-bold ${
                        wicketRuns === r
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                          : 'border-white/10 bg-[#070D0A] text-slate-300'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setWicketModalOpen(false)}
                className="flex-1 rounded-xl border border-white/10 bg-white/5 py-2.5 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  handleScoreBall({
                    runsBat: dismissalType === 'Run Out' ? wicketRuns : 0,
                    isWicket: true,
                    dismissalType,
                    dismissedPlayerId: dismissedId || activeInn.striker_id,
                  })
                }
                className="flex-1 rounded-xl bg-rose-500 py-2.5 text-xs font-bold text-white tap-feedback"
              >
                Confirm Out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
