'use strict';

/**
 * Offline PostgreSQL lexical & delimiter checker for migration SQL emitted by up()/down().
 * Detects unterminated dollar-quoted strings (PostgreSQL 42601), quotes, block comments,
 * unbalanced parentheses, and malformed CREATE FUNCTION ... LANGUAGE plpgsql bodies.
 */
function lintPostgresSql(sql) {
  if (typeof sql !== 'string' || !sql.trim()) {
    throw new Error('EMPTY_SQL_STATEMENT');
  }
  const n = sql.length;
  let i = 0;
  let parenDepth = 0;
  const dollarQuotes = [];

  while (i < n) {
    const ch = sql[i];
    const next = i + 1 < n ? sql[i + 1] : '';

    // Single-line comment
    if (ch === '-' && next === '-') {
      i += 2;
      while (i < n && sql[i] !== '\n') i++;
      continue;
    }

    // Nested block comments /* ... */
    if (ch === '/' && next === '*') {
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        if (sql[i] === '/' && sql[i + 1] === '*') {
          depth++;
          i += 2;
        } else if (sql[i] === '*' && sql[i + 1] === '/') {
          depth--;
          i += 2;
        } else {
          i++;
        }
      }
      if (depth !== 0) {
        throw new Error('UNTERMINATED_BLOCK_COMMENT');
      }
      continue;
    }

    // Single-quoted string (including E'...' escape strings)
    if (ch === "'" || ((ch === 'E' || ch === 'e') && next === "'" && (i === 0 || !/[A-Za-z0-9_$]/.test(sql[i - 1])))) {
      const isEscape = ch === 'E' || ch === 'e';
      i += isEscape ? 2 : 1;
      let closed = false;
      while (i < n) {
        if (isEscape && sql[i] === '\\') {
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            i += 2;
            continue;
          }
          i++;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        throw new Error('UNTERMINATED_SINGLE_QUOTE');
      }
      continue;
    }

    // Double-quoted identifier
    if (ch === '"') {
      i++;
      let closed = false;
      while (i < n) {
        if (sql[i] === '"') {
          if (sql[i + 1] === '"') {
            i += 2;
            continue;
          }
          i++;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        throw new Error('UNTERMINATED_DOUBLE_QUOTE');
      }
      continue;
    }

    // Dollar-quoted string ($tag$...$tag$ or $$...$$); positional params ($1, $2) have a digit after $
    if (ch === '$') {
      const rest = sql.slice(i);
      const tagMatch = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(rest);
      if (tagMatch) {
        const tag = tagMatch[0];
        const bodyStart = i + tag.length;
        const closeIndex = sql.indexOf(tag, bodyStart);
        if (closeIndex === -1) {
          throw new Error('UNTERMINATED_DOLLAR_QUOTE:' + tag);
        }
        dollarQuotes.push({
          tag,
          start: i,
          end: closeIndex + tag.length,
          body: sql.slice(bodyStart, closeIndex),
        });
        i = closeIndex + tag.length;
        continue;
      }
      const paramMatch = /^\$[0-9]+/.exec(rest);
      if (paramMatch) {
        i += paramMatch[0].length;
        continue;
      }
      // Stray '$' outside quotes/identifiers/positional parameters
      throw new Error('UNEXPECTED_DOLLAR_TOKEN_AT_' + i);
    }

    if (ch === '(') {
      parenDepth++;
    } else if (ch === ')') {
      parenDepth--;
      if (parenDepth < 0) {
        throw new Error('UNBALANCED_PARENTHESES_CLOSE');
      }
    }
    i++;
  }

  if (parenDepth !== 0) {
    throw new Error('UNBALANCED_PARENTHESES_OPEN');
  }

  // Validate PL/pgSQL function bodies if present
  if (/^\s*CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\b/i.test(sql) && /\bLANGUAGE\s+plpgsql\b/i.test(sql)) {
    if (dollarQuotes.length === 0) {
      throw new Error('PLPGSQL_FUNCTION_MISSING_DOLLAR_QUOTED_BODY');
    }
    for (const dq of dollarQuotes) {
      lintPostgresSql(dq.body);
      if (!/\bBEGIN\b/i.test(dq.body) || !/\bEND\s*;/i.test(dq.body)) {
        throw new Error('PLPGSQL_BODY_MISSING_BEGIN_END');
      }
    }
  }

  return { ok: true, dollarQuotesCount: dollarQuotes.length };
}

async function inspectMigrationInstance(instance, label) {
  const upSql = [];
  const downSql = [];
  const makeRunner = (sink) => ({
    query: async (statement) => {
      sink.push(statement);
      if (/^\s*SELECT\b/i.test(String(statement))) {
        return [new Proxy({}, { get: (_t, prop) => (typeof prop === 'symbol' ? undefined : 0) })];
      }
      return [];
    },
    hasTable: async () => false,
    hasColumn: async () => false,
  });
  await instance.up(makeRunner(upSql));
  await instance.down(makeRunner(downSql));
  if (upSql.length === 0) throw new Error('MIGRATION_EMPTY_UP:' + label);
  if (downSql.length === 0) throw new Error('MIGRATION_EMPTY_DOWN:' + label);
  for (let idx = 0; idx < upSql.length; idx++) {
    try {
      lintPostgresSql(upSql[idx]);
    } catch (err) {
      throw new Error(`MIGRATION_SQL_INVALID:${label}:up[${idx}]:${err.message}`);
    }
  }
  for (let idx = 0; idx < downSql.length; idx++) {
    try {
      lintPostgresSql(downSql[idx]);
    } catch (err) {
      throw new Error(`MIGRATION_SQL_INVALID:${label}:down[${idx}]:${err.message}`);
    }
  }
  return { name: instance.name || label, upSql, downSql };
}

function findMigrationClasses(mod) {
  return Object.values(mod).filter(
    (v) => typeof v === 'function' && v.prototype && typeof v.prototype.up === 'function' && typeof v.prototype.down === 'function',
  );
}

module.exports = { lintPostgresSql, inspectMigrationInstance, findMigrationClasses };
