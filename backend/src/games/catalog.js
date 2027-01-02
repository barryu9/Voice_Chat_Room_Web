const { check, validateOptions, preset, shuffle } = require('./rules');

// Adapter for games with a secret deck. Other kinds of games can implement
// the same table contract without decks, factions or an elimination system.
function deduction(rules) {
  return {
    ...rules,
    defaults: size => preset(rules, size),
    configure: (input, capacity) => validateOptions(rules, input, capacity),
    schema(capacity) {
      const presets = [];
      for (let n = rules.min; n <= capacity; ++n) presets.push(preset(rules, n));
      return { skills: rules.skills, clocks: rules.clocks, presets };
    },
    deal(game) {
      const deck = shuffle(game.options.roles.flatMap(r => Array(r.count).fill(r)));
      game.seats.forEach((seat, i) => {
        seat.role = deck[i];
        seat.used = 0;
        seat.notes = [];
      });
    },
    project(game, seat) {
      if (!seat.role) return {};
      return {
        role: seat.role, used: seat.used, notes: seat.notes,
        choice: game.choices[seat.no], ...rules.view(game, seat),
      };
    },
    reveal(game) {
      return game.seats.map(s => ({ no: s.no, role: s.role }));
    },
  };
}

const { createMystery } = require('./mystery');
const games = [
  deduction(require('./moon')), deduction(require('./harbor')),
  createMystery(require('./mystery/rain')), createMystery(require('./mystery/inn')),
  createMystery(require('./mystery/campus')),
];

function getPack(id) {
  const pack = games.find(p => p.id === id);
  check(pack, '该玩法不可用');
  return pack;
}

function capacityFor(id, maxUsers) {
  const pack = getPack(id);
  check(Number.isInteger(maxUsers) && maxUsers >= pack.min, pack.title + '至少需要 ' + pack.min + ' 个座位');
  return Math.min(pack.max, maxUsers);
}

module.exports = { getPack, capacityFor, games };
