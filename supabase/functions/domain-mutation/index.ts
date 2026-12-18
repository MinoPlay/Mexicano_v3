import { handleOptions, json } from '../_shared/http.ts';
import { effectivePlayerId, requireUser } from '../_shared/access.ts';
import { authorizeNotification } from '../_shared/notifications.ts';

type Grant = {
  role: 'member' | 'admin';
  selected_player_id: string | null;
  expires_at: string;
  revoked_at: string | null;
};

async function requireGrant(client: any, userId: string): Promise<Grant> {
  const { data, error } = await client
    .from('app_access_grants')
    .select('role,selected_player_id,expires_at,revoked_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  if (!data || data.revoked_at) {
    throw new Error('Active app access is required');
  }
  return {
    ...data,
    role: data.role === 'admin' && Date.parse(data.expires_at) > Date.now() ? 'admin' : 'member',
    selected_player_id: await effectivePlayerId(client, userId, data.selected_player_id),
  };
}

function requireAdmin(grant: Grant) {
  if (grant.role !== 'admin') throw new Error('Admin access is required');
}

async function audit(client: any, userId: string, grant: Grant, action: string, entityType: string, entityId: string | null, afterData: unknown) {
  const { error } = await client.from('audit_events').insert({
    actor_user_id: userId,
    actor_player_id: grant.selected_player_id,
    action,
    entity_type: entityType,
    entity_id: entityId,
    after_data: afterData,
  });
  if (error) throw error;
}

async function resolvePlayer(client: any, name: string) {
  const { data, error } = await client.rpc('resolve_legacy_player_id', { p_name: name });
  if (error) throw error;
  return data;
}

async function triggerOutboxDispatch() {
  const baseUrl = Deno.env.get('SUPABASE_URL')?.replace(/\/$/, '');
  const secret = Deno.env.get('OUTBOX_DISPATCH_SECRET');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!baseUrl || !secret || !serviceRoleKey) {
    throw new Error('Outbox dispatcher configuration is missing');
  }

  const response = await fetch(`${baseUrl}/functions/v1/dispatch-outbox`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
      'x-outbox-secret': secret,
    },
  });
  if (!response.ok) {
    throw new Error(`Outbox dispatcher failed (${response.status})`);
  }
}

async function saveTournament(client: any, userId: string, grant: Grant, payload: any) {
  requireAdmin(grant);
  const dataset = {
    players: [],
    tournaments: payload.tournaments || [],
    tournament_players: payload.tournament_players || [],
    matches: payload.matches || [],
    match_players: payload.match_players || [],
    doodle_availability: [],
    attendance_records: [],
    attendance_players: [],
    replace_matches: true,
  };
  const { data, error } = await client.rpc('import_legacy_dataset', { payload: dataset });
  if (error) throw error;
  const date = payload.tournaments?.[0]?.tournament_date || null;
  await audit(client, userId, grant, 'save', 'tournament', date, {
    matches: dataset.matches.length,
    complete: payload.tournaments?.[0]?.status === 'completed',
    access_code: payload.tournaments?.[0]?.access_code ?? null,
    courts: payload.tournaments?.[0]?.courts ?? null,
  });
  return data;
}

async function confirmAttendance(client: any, userId: string, grant: Grant, payload: any) {
  if (!grant.selected_player_id) throw new Error('Select a player before confirming attendance');
  const playerId = await resolvePlayer(client, payload.player_name);
  if (grant.role !== 'admin' && playerId !== grant.selected_player_id) {
    throw new Error('You can only confirm your own attendance');
  }
  const { data: tournament, error: tournamentError } = await client
    .from('tournaments')
    .select('id')
    .eq('tournament_date', payload.date)
    .maybeSingle();
  if (tournamentError) throw tournamentError;
  if (!tournament) throw new Error('Tournament not found');
  const { error } = await client
    .from('tournament_players')
    .update({ confirmed: true })
    .eq('tournament_id', tournament.id)
    .eq('player_id', playerId);
  if (error) throw error;
  await audit(client, userId, grant, 'confirm_attendance', 'tournament', tournament.id, {
    player_id: playerId,
  });
  return { changed: true };
}

async function saveDoodle(client: any, userId: string, grant: Grant, payload: any) {
  // One transaction: availability, changelog (only this save's entries),
  // sit-out volunteers and audit are validated and written, or nothing is.
  const { error } = await client.rpc('save_doodle_changes', {
    p_year_month: payload.year_month,
    p_entries: Array.isArray(payload.entries) ? payload.entries : [],
    p_changes: Array.isArray(payload.changes) ? payload.changes : [],
    p_sit_outs: Array.isArray(payload.sit_outs) ? payload.sit_outs : [],
    p_actor_user_id: userId,
    p_actor_player_id: grant.selected_player_id,
    p_is_admin: grant.role === 'admin',
  });
  if (error) throw error;
  return { saved: true };
}

async function saveManualAttendance(client: any, userId: string, grant: Grant, payload: any) {
  requireAdmin(grant);
  const entries = Array.isArray(payload.entries) ? payload.entries : [];
  // One transaction: validate, replace and audit, or change nothing.
  const { data, error } = await client.rpc('replace_manual_attendance', {
    p_entries: entries,
    p_actor_user_id: userId,
    p_actor_player_id: grant.selected_player_id,
  });
  if (error) throw error;
  return { saved: data };
}

async function addPlayer(client: any, userId: string, grant: Grant, payload: any) {
  requireAdmin(grant);
  const name = String(payload.name || '').trim();
  if (!name) throw new Error('Player name is required');
  const { data, error } = await client.from('players').insert({ name }).select('id,name').single();
  if (error) throw error;
  await audit(client, userId, grant, 'create', 'player', data.id, data);
  return data;
}

async function deleteTournament(client: any, userId: string, grant: Grant, payload: any) {
  requireAdmin(grant);
  const { data, error } = await client
    .from('tournaments')
    .delete()
    .eq('tournament_date', payload.date)
    .select('id')
    .maybeSingle();
  if (error) throw error;
  await audit(client, userId, grant, 'delete', 'tournament', data?.id || payload.date, null);
  return { deleted: Boolean(data) };
}

async function enqueue(client: any, userId: string, grant: Grant, payload: any) {
  const playerName = grant.selected_player_id
    ? (await client.from('players').select('name').eq('id', grant.selected_player_id).single()).data?.name ?? null
    : null;
  const notification = authorizeNotification({ role: grant.role, playerName, userId }, payload);
  const correlationId = crypto.randomUUID();
  const { data, error } = await client.rpc('enqueue_notification', {
    p_idempotency_key: notification.idempotency_key,
    p_channel: notification.channel,
    p_event_type: notification.event_type,
    p_payload: notification.payload,
    p_correlation_id: correlationId,
  });
  if (error) throw error;
  await triggerOutboxDispatch();
  await audit(client, userId, grant, 'enqueue', 'notification', data, {
    channel: notification.channel,
    event_type: notification.event_type,
    correlation_id: correlationId,
  });
  return { id: data, correlation_id: correlationId };
}

Deno.serve(async (request) => {
  const options = handleOptions(request);
  if (options) return options;
  try {
    const { client, user } = await requireUser(request);
    const grant = await requireGrant(client, user.id);
    const { operation, payload = {} } = await request.json();
    const handlers: Record<string, () => Promise<unknown>> = {
      'save_tournament': () => saveTournament(client, user.id, grant, payload),
      'confirm_attendance': () => confirmAttendance(client, user.id, grant, payload),
      'save_doodle': () => saveDoodle(client, user.id, grant, payload),
      'save_manual_attendance': () => saveManualAttendance(client, user.id, grant, payload),
      'add_player': () => addPlayer(client, user.id, grant, payload),
      'delete_tournament': () => deleteTournament(client, user.id, grant, payload),
      'enqueue_notification': () => enqueue(client, user.id, grant, payload),
    };
    const handler = handlers[operation];
    if (!handler) return json({ message: `Unsupported operation: ${operation}` }, 400);
    return json(await handler());
  } catch (error) {
    return json({ message: error.message || 'Mutation failed' }, 400);
  }
});
