import outputs from './outputs.json' with {type: 'json'};
import index from './index.json' with {type: 'json'};
import {classify} from '../../lib/server/hq47/selector.mjs';
import {comparable, topicText} from '../../lib/server/validation.mjs';

const byId = new Map(outputs.map(row => [row.id, row]));
const sceneMatch = Object.entries(index.scenePatterns).map(([id, pattern]) => [id, new RegExp(pattern, 'u')]);
const key = value => comparable(topicText(value));
function bigrams(value) {
  const chars = [...value];
  return new Set(chars.slice(1).map((char, position) => chars[position] + char));
}
function similarity(a, b) {
  const x = bigrams(a), y = bigrams(b);
  return 2 * [...x].filter(value => y.has(value)).length / Math.max(1, x.size + y.size);
}

// Returns a display-ready answer only. The caller controls the eligible IDs and use-history scope.
export function selectExample(topic, {approvedIds = [], used = [], avoid = [], preferredIds = []} = {}) {
  const clean = topicText(topic);
  const topicKey = key(clean);
  const kind = classify(clean);
  if (!kind || !topicKey || index.protectedTopicKeys.some(h => h === topicKey || similarity(h, topicKey) >= .68)) return null;
  const approved = new Set(approvedIds), previous = new Set(used), ignored = new Set(avoid.map(comparable));
  const scenes = new Set(sceneMatch.filter(([, pattern]) => pattern.test(clean)).map(([id]) => id));
  const rows = (index.byKind[kind] ?? []).filter(id => approved.has(id) && !previous.has(id))
    .map(id => byId.get(id))
    .filter(row => key(row.topic) !== topicKey && similarity(key(row.topic), topicKey) < .68 && !ignored.has(comparable(row.answer)))
    .map(row => ({row, shared: row.scenes.filter(scene => scenes.has(scene)).length}));
  const priority = id => preferredIds.includes(id) ? preferredIds.indexOf(id) : preferredIds.length;
  rows.sort((a, b) => priority(a.row.id) - priority(b.row.id) || b.shared - a.shared || a.row.id.localeCompare(b.row.id));
  const selected = rows[0]?.row;
  return selected ? {id: selected.id, answer: selected.answer} : null;
}
