'use strict';

// The people who publish projects: finding them and listing what they have out.
const modrinth = require('./sources/modrinth');
const curseforge = require('./sources/curseforge');
const steam = require('./sources/steam');
const thunderstore = require('./sources/thunderstore');
const { gameById } = require('../shared/games');

const LIMIT = 50; // most recently updated projects kept per creator

/** Newest first. */
const byUpdate = (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt));

/**
 * The people behind one project.
 * @returns {Promise<{source: string, creatorId: string, name: string, iconUrl: string|null}[]>}
 */
async function ofProject(source, projectId, settings, fetchFn) {
  if (source === 'modrinth') return modrinth.getMembers(projectId, fetchFn);
  if (source === 'curseforge') return curseforge.getAuthors(projectId, settings.curseforgeApiKey, fetchFn);
  if (source === 'thunderstore') return thunderstore.getTeam(projectId);
  return steam.getCreator(projectId, settings.steamApiKey, fetchFn);
}

/** Creators matching a name, as far as each source can search for people. */
async function search(source, query, settings, fetchFn, game = gameById('minecraft')) {
  if (source === 'modrinth') return modrinth.findUser(query, fetchFn);
  if (source === 'curseforge') return curseforge.findAuthors(query, settings.curseforgeApiKey, fetchFn, game.curseforgeId);
  if (source === 'thunderstore') return thunderstore.findTeam(query, game.community, fetchFn);
  return steam.findProfile(query, settings.steamApiKey, fetchFn);
}

/** A creator's projects in one game, most recently updated first. */
async function projectsOf(creator, settings, fetchFn, added) {
  const { source, creatorId } = creator;
  const game = gameById(creator.game, added);
  let projects;
  if (source === 'modrinth') projects = await modrinth.getUserProjects(creatorId, fetchFn, LIMIT);
  else if (source === 'curseforge') projects = await curseforge.getAuthorMods(creatorId, settings.curseforgeApiKey, fetchFn, LIMIT, game.curseforgeId);
  else if (source === 'thunderstore') projects = await thunderstore.getTeamPackages(creatorId, game.community, fetchFn, LIMIT);
  else projects = await steam.getUserFiles(creatorId, game.steamAppId, settings.steamApiKey, fetchFn, LIMIT);
  return projects.sort(byUpdate).slice(0, LIMIT);
}

/**
 * Flag what changed since the last look. A project not seen before counts as new only if
 * it was created after that look, so an old one sliding into the newest 50 stays quiet.
 * @param {any[]} previous
 * @param {any[]} fresh
 * @param {string|null} since when `previous` was fetched; null on the first look
 */
function diffProjects(previous, fresh, since) {
  const known = new Map(previous.map((p) => [p.projectId, p]));
  const after = (date) => since !== null && Date.parse(date) > Date.parse(since);
  return fresh.map((project) => {
    const old = known.get(project.projectId);
    if (old) {
      const changed = Date.parse(project.updatedAt) > Date.parse(old.updatedAt);
      return { ...project, flag: changed && old.flag !== 'new' ? 'updated' : old.flag };
    }
    if (after(project.createdAt)) return { ...project, flag: 'new' };
    return { ...project, flag: after(project.updatedAt) ? 'updated' : null };
  });
}

/**
 * Look at every followed creator, one at a time to stay within rate limits. A failure
 * keeps what was known and records the error.
 */
async function refresh(list, settings, fetchFn, now, added) {
  const results = [];
  for (const creator of list) {
    try {
      const projects = await projectsOf(creator, settings, fetchFn, added);
      results.push({ ...creator, projects: diffProjects(creator.projects, projects, creator.checkedAt), checkedAt: now.toISOString(), error: null });
    } catch (err) {
      results.push({ ...creator, error: (err && err.code) || 'UNKNOWN' });
    }
  }
  return results;
}

module.exports = { ofProject, search, projectsOf, diffProjects, refresh };
