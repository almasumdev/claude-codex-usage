// Real answers captured on 2026-12-22, with account ids removed.
export const codexReply = {
  ordinaryUsageAllowed: true,
  rateLimits: {
    limitId: 'codex',
    limitName: null,
    primary: { usedPercent: 95, windowDurationMins: 300, resetsAt: 1797941491 },
    secondary: { usedPercent: 72, windowDurationMins: 10080, resetsAt: 1798352091 },
    planType: 'plus',
    rateLimitReachedType: null,
  },
  rateLimitsByLimitId: {
    codex: {
      limitId: 'codex',
      limitName: null,
      primary: { usedPercent: 95, windowDurationMins: 300, resetsAt: 1797941491 },
      secondary: { usedPercent: 72, windowDurationMins: 10080, resetsAt: 1798352091 },
      planType: 'plus',
    },
  },
  rateLimitResetCredits: { availableCount: 1, credits: [] },
};

export const claudeReply = {
  five_hour: null,
  seven_day: { utilization: 45, resets_at: '2026-12-27T07:00:00+00:00' },
  seven_day_opus: null,
  extra_usage: { is_enabled: false },
  limits: [
    {
      kind: 'weekly_all',
      group: 'weekly',
      percent: 45,
      resets_at: '2026-12-27T07:00:00+00:00',
      scope: null,
      is_active: true,
    },
    {
      kind: 'weekly_scoped',
      group: 'weekly',
      percent: 2,
      resets_at: '2026-12-27T07:00:00+00:00',
      scope: { model: { id: null, display_name: 'Fable' }, surface: null },
      is_active: false,
    },
  ],
};
