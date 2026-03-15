import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';

const FIBONACCI_VALUES = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, -1] as const;
type FibonacciValue = (typeof FIBONACCI_VALUES)[number];

interface PokerSession {
  id: string;
  code: string;
  created_by: string;
  current_round: number;
  is_revealed: boolean;
  is_active: boolean;
  created_at: string;
}

interface PokerParticipant {
  id: string;
  session_id: string;
  user_id: string;
  name: string;
  is_moderator: boolean;
  created_at: string;
}

interface PokerVote {
  id: string;
  session_id: string;
  participant_id: string;
  round: number;
  value: number;
  created_at: string;
}

function formatValue(value: FibonacciValue | number) {
  if (value === -1) return '?';
  return value.toString();
}

function generateSessionCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

const ScrumPoker: React.FC = () => {
  const { user, supabase } = useAuth();

  const [session, setSession] = useState<PokerSession | null>(null);
  const [participant, setParticipant] = useState<PokerParticipant | null>(null);
  const [participants, setParticipants] = useState<PokerParticipant[]>([]);
  const [votes, setVotes] = useState<PokerVote[]>([]);

  const [displayName, setDisplayName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [isCreatingSession, setIsCreatingSession] = useState(false);
  const [isJoiningSession, setIsJoiningSession] = useState(false);
  const [selectedValue, setSelectedValue] = useState<FibonacciValue | null>(null);
  const [submittingVote, setSubmittingVote] = useState(false);
  const [isLoadingState, setIsLoadingState] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isModerator = useMemo(
    () => Boolean(participant?.is_moderator),
    [participant]
  );

  const currentRoundVotes = useMemo(
    () => (session ? votes.filter((v) => v.round === session.current_round) : []),
    [votes, session]
  );

  const myVote = useMemo(() => {
    if (!participant || !session) return null;
    return currentRoundVotes.find((v) => v.participant_id === participant.id) ?? null;
  }, [participant, session, currentRoundVotes]);

  const hasEveryoneVoted = useMemo(() => {
    if (!session) return false;
    if (!participants.length) return false;
    const votedIds = new Set(
      currentRoundVotes.map((v) => v.participant_id)
    );
    return participants.every((p) => votedIds.has(p.id));
  }, [participants, currentRoundVotes, session]);

  const voteStatistics = useMemo(() => {
    if (!session || !currentRoundVotes.length || !session.is_revealed) {
      return null;
    }
    const numericVotes = currentRoundVotes
      .map((v) => v.value)
      .filter((v) => v >= 0);
    if (!numericVotes.length) return null;
    const min = Math.min(...numericVotes);
    const max = Math.max(...numericVotes);
    const avg =
      numericVotes.reduce((sum, v) => sum + v, 0) / numericVotes.length;
    return {
      min,
      max,
      avg: Number.isNaN(avg) ? null : avg,
    };
  }, [currentRoundVotes, session]);

  const loadSessionState = async (sessionId: string) => {
    setIsLoadingState(true);
    setError(null);
    try {
      const { data: sessionData, error: sessionError } = await supabase
        .from('poker_sessions')
        .select('*')
        .eq('id', sessionId)
        .maybeSingle();

      if (sessionError) throw sessionError;
      if (!sessionData) {
        throw new Error('Session not found');
      }

      const { data: participantsData, error: participantsError } = await supabase
        .from('poker_participants')
        .select('*')
        .eq('session_id', sessionId)
        .order('created_at', { ascending: true });

      if (participantsError) throw participantsError;

      const { data: votesData, error: votesError } = await supabase
        .from('poker_votes')
        .select('*')
        .eq('session_id', sessionId);

      if (votesError) throw votesError;

      setSession(sessionData as PokerSession);
      setParticipants((participantsData ?? []) as PokerParticipant[]);
      setVotes((votesData ?? []) as PokerVote[]);

      if (user) {
        const me =
          participantsData?.find((p) => p.user_id === user.id) ?? null;
        setParticipant(me as PokerParticipant | null);
      }
    } catch (e) {
      const message =
        e instanceof Error ? e.message : 'Failed to load session state';
      setError(message);
    } finally {
      setIsLoadingState(false);
    }
  };

  useEffect(() => {
    if (!session) return;
    const interval = setInterval(() => {
      loadSessionState(session.id).catch(() => {
        // errors handled in loadSessionState
      });
    }, 3000);

    return () => clearInterval(interval);
  }, [session]);

  const handleCreateSession = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user || !displayName.trim()) {
      setError('Please provide a name.');
      return;
    }

    setIsCreatingSession(true);
    setError(null);

    try {
      const code = generateSessionCode();

      const { data: sessionData, error: sessionError } = await supabase
        .from('poker_sessions')
        .insert({
          code,
          created_by: user.id,
          current_round: 1,
          is_revealed: false,
          is_active: true,
        })
        .select('*')
        .single();

      if (sessionError) throw sessionError;

      const { data: participantData, error: participantError } = await supabase
        .from('poker_participants')
        .insert({
          session_id: sessionData.id,
          user_id: user.id,
          name: displayName.trim(),
          is_moderator: true,
        })
        .select('*')
        .single();

      if (participantError) throw participantError;

      setSession(sessionData as PokerSession);
      setParticipant(participantData as PokerParticipant);
      setParticipants([participantData as PokerParticipant]);
      setVotes([]);
      setSelectedValue(null);
    } catch (e) {
      const message =
        e instanceof Error ? e.message : 'Failed to create session';
      setError(message);
    } finally {
      setIsCreatingSession(false);
    }
  };

  const handleJoinSession = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user || !displayName.trim() || !joinCode.trim()) {
      setError('Please provide a name and session code.');
      return;
    }

    setIsJoiningSession(true);
    setError(null);

    try {
      const normalizedCode = joinCode.trim().toUpperCase();

      const { data: sessionData, error: sessionError } = await supabase
        .from('poker_sessions')
        .select('*')
        .eq('code', normalizedCode)
        .eq('is_active', true)
        .maybeSingle();

      if (sessionError) throw sessionError;
      if (!sessionData) {
        throw new Error('Active session not found for this code.');
      }

      const { data: existingParticipant, error: existingError } = await supabase
        .from('poker_participants')
        .select('*')
        .eq('session_id', sessionData.id)
        .eq('user_id', user.id)
        .maybeSingle();

      if (existingError) throw existingError;

      let participantRecord: PokerParticipant | null = existingParticipant as PokerParticipant | null;

      if (!participantRecord) {
        const { data: participantData, error: participantError } = await supabase
          .from('poker_participants')
          .insert({
            session_id: sessionData.id,
            user_id: user.id,
            name: displayName.trim(),
            is_moderator: false,
          })
          .select('*')
          .single();

        if (participantError) throw participantError;
        participantRecord = participantData as PokerParticipant;
      }

      setSession(sessionData as PokerSession);
      setParticipant(participantRecord);
      await loadSessionState(sessionData.id);
      setSelectedValue(null);
    } catch (e) {
      const message =
        e instanceof Error ? e.message : 'Failed to join session';
      setError(message);
    } finally {
      setIsJoiningSession(false);
    }
  };

  const handleCastVote = async (value: FibonacciValue) => {
    if (!session || !participant) return;
    setSubmittingVote(true);
    setError(null);
    try {
      const { data, error: voteError } = await supabase
        .from('poker_votes')
        .upsert(
          {
            session_id: session.id,
            participant_id: participant.id,
            round: session.current_round,
            value,
          },
          {
            onConflict: 'session_id,participant_id,round',
          }
        )
        .select('*')
        .single();

      if (voteError) throw voteError;

      setSelectedValue(value);
      setVotes((prev) => {
        const others = prev.filter(
          (v) =>
            !(
              v.session_id === session.id &&
              v.participant_id === participant.id &&
              v.round === session.current_round
            )
        );
        return [...others, data as PokerVote];
      });
    } catch (e) {
      const message =
        e instanceof Error ? e.message : 'Failed to submit vote';
      setError(message);
    } finally {
      setSubmittingVote(false);
    }
  };

  const handleRevealVotes = async () => {
    if (!session || !isModerator) return;
    setError(null);
    try {
      const { data, error: updateError } = await supabase
        .from('poker_sessions')
        .update({ is_revealed: true })
        .eq('id', session.id)
        .select('*')
        .single();

      if (updateError) throw updateError;
      setSession(data as PokerSession);
    } catch (e) {
      const message =
        e instanceof Error ? e.message : 'Failed to reveal votes';
      setError(message);
    }
  };

  const handleNewRound = async () => {
    if (!session || !isModerator) return;
    setError(null);
    try {
      const nextRound = session.current_round + 1;
      const { data, error: updateError } = await supabase
        .from('poker_sessions')
        .update({ current_round: nextRound, is_revealed: false })
        .eq('id', session.id)
        .select('*')
        .single();

      if (updateError) throw updateError;
      setSession(data as PokerSession);
      setSelectedValue(null);
      setVotes((prev) => prev.filter((v) => v.round !== nextRound));
    } catch (e) {
      const message =
        e instanceof Error ? e.message : 'Failed to start new round';
      setError(message);
    }
  };

  const handleResetSession = async () => {
    if (!session || !isModerator) return;
    setError(null);
    try {
      await supabase
        .from('poker_votes')
        .delete()
        .eq('session_id', session.id);

      const { data, error: updateError } = await supabase
        .from('poker_sessions')
        .update({ current_round: 1, is_revealed: false })
        .eq('id', session.id)
        .select('*')
        .single();

      if (updateError) throw updateError;

      setSession(data as PokerSession);
      setVotes([]);
      setSelectedValue(null);
    } catch (e) {
      const message =
        e instanceof Error ? e.message : 'Failed to reset session';
      setError(message);
    }
  };

  const handleLeaveSession = () => {
    setSession(null);
    setParticipant(null);
    setParticipants([]);
    setVotes([]);
    setSelectedValue(null);
    setError(null);
  };

  if (!user) {
    return (
      <main className="min-h-screen bg-primary-dark pt-20 px-4 flex items-center justify-center">
        <div className="max-w-md w-full bg-primary p-6 rounded-lg shadow-lg border border-white/10">
          <h1 className="text-2xl font-semibold text-white mb-4">
            Planning Poker
          </h1>
          <p className="text-white/80">
            Please sign in to use the Scrum Poker voting system.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-primary-dark pt-20 px-4 pb-12">
      <div className="max-w-5xl mx-auto">
        <header className="mb-8">
          <h1 className="text-3xl md:text-4xl font-bold text-white mb-2">
            Scrum Poker
          </h1>
          <p className="text-white/80 max-w-2xl">
            Create or join a planning session, vote with Fibonacci story points,
            and reveal results together once everyone has voted.
          </p>
        </header>

        {error && (
          <div className="mb-6 rounded-md bg-red-500/10 border border-red-500/40 px-4 py-3 text-red-100">
            <p className="font-medium">Something went wrong</p>
            <p className="text-sm">{error}</p>
          </div>
        )}

        {!session ? (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <form
              onSubmit={handleCreateSession}
              className="bg-primary border border-white/10 rounded-xl p-6 shadow-lg"
            >
              <h2 className="text-xl font-semibold text-white mb-3">
                Start a New Session
              </h2>
              <p className="text-white/70 text-sm mb-4">
                You&apos;ll be the moderator for this session. Share the code
                with your team so they can join and vote.
              </p>
              <label className="block mb-4">
                <span className="text-sm text-white/80 mb-1 block">
                  Your name
                </span>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3 py-2 rounded-md bg-primary-dark/60 border border-white/20 text-white placeholder-white/50 focus:outline-none focus:ring-2 focus:ring-primary-light"
                  placeholder="e.g. Alex (Moderator)"
                />
              </label>
              <button
                type="submit"
                disabled={isCreatingSession}
                className="w-full inline-flex justify-center items-center px-4 py-2.5 rounded-md bg-primary-light text-primary-dark font-medium hover:bg-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isCreatingSession ? 'Creating session…' : 'Create Session'}
              </button>
            </form>

            <form
              onSubmit={handleJoinSession}
              className="bg-primary border border-white/10 rounded-xl p-6 shadow-lg"
            >
              <h2 className="text-xl font-semibold text-white mb-3">
                Join an Existing Session
              </h2>
              <p className="text-white/70 text-sm mb-4">
                Enter your name and the session code shared by your moderator to
                join the voting.
              </p>
              <label className="block mb-4">
                <span className="text-sm text-white/80 mb-1 block">
                  Your name
                </span>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3 py-2 rounded-md bg-primary-dark/60 border border-white/20 text-white placeholder-white/50 focus:outline-none focus:ring-2 focus:ring-primary-light"
                  placeholder="e.g. Taylor"
                />
              </label>
              <label className="block mb-4">
                <span className="text-sm text-white/80 mb-1 block">
                  Session code
                </span>
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 rounded-md bg-primary-dark/60 border border-white/20 text-white placeholder-white/50 focus:outline-none focus:ring-2 focus:ring-primary-light uppercase tracking-widest"
                  placeholder="ABC123"
                />
              </label>
              <button
                type="submit"
                disabled={isJoiningSession}
                className="w-full inline-flex justify-center items-center px-4 py-2.5 rounded-md bg-primary-light text-primary-dark font-medium hover:bg-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isJoiningSession ? 'Joining…' : 'Join Session'}
              </button>
            </form>
          </section>
        ) : (
          <section className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <p className="text-sm text-white/70 mb-1">
                  Session code (share with your team)
                </p>
                <div className="inline-flex items-center gap-3">
                  <span className="inline-flex items-center justify-center px-4 py-2 rounded-md bg-primary text-white font-mono tracking-[0.3em] text-sm border border-white/20 select-all">
                    {session.code}
                  </span>
                  <span className="text-xs text-white/60">
                    Round {session.current_round}
                  </span>
                  {isLoadingState && (
                    <span className="text-xs text-white/50">
                      Syncing…
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleLeaveSession}
                  className="px-3 py-2 rounded-md border border-white/20 text-sm text-white/80 hover:bg-white/10 transition-colors"
                >
                  Leave session
                </button>
                {isModerator && (
                  <>
                    <button
                      type="button"
                      onClick={handleRevealVotes}
                      disabled={session.is_revealed || !currentRoundVotes.length}
                      className="px-4 py-2 rounded-md bg-emerald-400 text-primary-dark text-sm font-medium hover:bg-emerald-300 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {session.is_revealed ? 'Votes revealed' : 'Reveal votes'}
                    </button>
                    <button
                      type="button"
                      onClick={handleNewRound}
                      className="px-4 py-2 rounded-md bg-primary-light text-primary-dark text-sm font-medium hover:bg-white transition-colors"
                    >
                      New round
                    </button>
                    <button
                      type="button"
                      onClick={handleResetSession}
                      className="px-3 py-2 rounded-md border border-red-500/60 text-sm text-red-200 hover:bg-red-500/20 transition-colors"
                    >
                      Reset all votes
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
              <div className="lg:col-span-2 bg-primary border border-white/10 rounded-xl p-6 shadow-lg">
                <h2 className="text-lg font-semibold text-white mb-3">
                  Cast your vote
                </h2>
                <p className="text-sm text-white/70 mb-4">
                  Select a Fibonacci number that represents the effort for the
                  current story. Your vote is only visible to you until the
                  moderator reveals all votes.
                </p>

                <div className="grid grid-cols-4 sm:grid-cols-6 gap-3 mb-4">
                  {FIBONACCI_VALUES.map((value) => {
                    const isSelected = selectedValue === value || myVote?.value === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => handleCastVote(value)}
                        disabled={submittingVote}
                        className={`aspect-[4/3] rounded-lg flex items-center justify-center text-lg font-semibold border transition-all ${
                          isSelected
                            ? 'bg-primary-light text-primary-dark border-white'
                            : 'bg-primary-dark/70 text-white border-white/20 hover:bg-primary-dark'
                        } disabled:opacity-60 disabled:cursor-not-allowed`}
                        aria-pressed={isSelected}
                      >
                        {formatValue(value)}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                  <div className="flex items-center gap-2 text-white/80">
                    <span
                      className={`inline-flex h-2 w-2 rounded-full ${
                        myVote ? 'bg-emerald-400' : 'bg-white/40'
                      }`}
                    />
                    <span>
                      {myVote
                        ? `You have voted (${formatValue(myVote.value as FibonacciValue)}).`
                        : 'You have not voted yet.'}
                    </span>
                  </div>
                  <div className="text-white/60">
                    {hasEveryoneVoted
                      ? 'Everyone has voted. The moderator can reveal the results.'
                      : 'Waiting for others to vote…'}
                  </div>
                </div>
              </div>

              <div className="bg-primary border border-white/10 rounded-xl p-6 shadow-lg space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold text-white">
                    Participants
                  </h2>
                  {isModerator && (
                    <span className="inline-flex items-center rounded-full bg-white/10 px-3 py-1 text-xs text-white/70">
                      Moderator view
                    </span>
                  )}
                </div>
                <ul className="space-y-2">
                  {participants.map((p) => {
                    const voteForParticipant = currentRoundVotes.find(
                      (v) => v.participant_id === p.id
                    );
                    const hasVoted = Boolean(voteForParticipant);

                    return (
                      <li
                        key={p.id}
                        className="flex items-center justify-between gap-3 rounded-md bg-primary-dark/70 px-3 py-2 border border-white/10"
                      >
                        <div className="flex items-center gap-2">
                          <div className="h-7 w-7 rounded-full bg-primary-light/20 flex items-center justify-center text-xs font-medium text-white border border-white/20">
                            {p.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <p className="text-sm text-white font-medium">
                              {p.name}
                              {p.id === participant?.id && (
                                <span className="ml-1 text-xs text-primary-light">
                                  (you)
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-white/60">
                              {p.is_moderator ? 'Moderator' : 'Member'}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${
                              hasVoted
                                ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/60'
                                : 'bg-white/5 text-white/70 border border-white/20'
                            }`}
                          >
                            {hasVoted ? 'Voted' : 'Waiting'}
                          </span>
                          {session.is_revealed && hasVoted && (
                            <span className="inline-flex items-center justify-center min-w-[2.5rem] px-2 py-1 rounded-md bg-primary-light text-primary-dark text-sm font-semibold">
                              {formatValue(
                                voteForParticipant!.value as FibonacciValue
                              )}
                            </span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                  {!participants.length && (
                    <li className="text-sm text-white/60">
                      No participants yet. Share the session code to invite your
                      team.
                    </li>
                  )}
                </ul>

                {session.is_revealed && voteStatistics && (
                  <div className="mt-4 rounded-md bg-primary-dark/70 border border-white/10 px-3 py-3 text-sm text-white">
                    <p className="font-medium mb-1">Round summary</p>
                    <p className="text-white/80">
                      Min: {voteStatistics.min} · Max: {voteStatistics.max}{' '}
                      {voteStatistics.avg !== null && (
                        <>· Avg: {voteStatistics.avg.toFixed(1)}</>
                      )}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}
      </div>
    </main>
  );
};

export default ScrumPoker;

