type Member = { userId: string; nickname: string };

// Only show a session suffix for shared names. Extend the prefix if two
// members also share the same first four characters of their ID.
export function memberCodes(members: Member[]) {
  const groups = new Map<string, string[]>();
  const current = new Map(members.map(user => [user.userId, user.nickname]));
  for (const [id, name] of current) {
    const group = groups.get(name);
    if (group) group.push(id);
    else groups.set(name, [id]);
  }
  const codes = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    let size = 4;
    while (new Set(group.map(id => id.slice(0, size))).size < group.length) size++;
    for (const id of group) codes.set(id, id.slice(0, size));
  }
  return codes;
}

export function memberLabel(member: Member, code?: string) {
  return code ? member.nickname + ' #' + code : member.nickname;
}
