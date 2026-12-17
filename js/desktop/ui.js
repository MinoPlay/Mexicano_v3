export { renderNav } from './components/nav.js';
import { renderLogs } from '../pages/git-logs.js';
import { renderAttendance } from './pages/attendance.js';
import { renderCreateTournament } from './pages/create-tournament.js';
import { renderDoodle } from './pages/doodle.js';
import { renderEloCharts } from './pages/elo-charts.js';
import { renderHome } from './pages/home.js';
import { renderPlayerCompare } from './pages/player-compare.js';
import { renderPlayers } from './pages/players.js';
import { renderSettings } from './pages/settings.js';
import { renderStatistics } from './pages/statistics.js';
import { renderTournament } from './pages/tournament.js';
import { renderTournaments } from './pages/tournaments.js';

export const routes = {
  '/': renderHome,
  '/tournaments': renderTournaments,
  '/tournament/:date': renderTournament,
  '/create-tournament': renderCreateTournament,
  '/players': renderPlayers,
  '/players/compare': renderPlayerCompare,
  '/statistics': renderStatistics,
  '/elo-charts': renderEloCharts,
  '/attendance': renderAttendance,
  '/doodle': renderDoodle,
  '/logs': renderLogs,
  '/settings': renderSettings,
};
