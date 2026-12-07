import { describe, it, expect } from 'bun:test';
import { TEMPLATES } from '../../registry';

// Every definition in the registry has to resolve by name. This catches the typo an
// install would otherwise fail on: a view naming a state that is not defined, an
// action pointing at a label that is not there.

for (const d of Object.values(TEMPLATES)) {
  describe(`definition ${d.id}`, () => {
    const states = new Set(d.states.map((s) => s.name));
    const types = new Set(d.issueTypes.map((t) => t.name));
    const labels = new Set([
      ...(d.labels ?? []).map((l) => l.name),
      ...(d.labelGroups ?? []).flatMap((g) => g.labels.map((l) => l.name)),
    ]);
    const fields = new Map((d.customFields ?? []).map((f) => [f.name, f]));

    function checkFilters(
      set: { conditions: { field: unknown; values?: unknown[] }[] } | undefined,
    ) {
      for (const c of set?.conditions ?? []) {
        if (typeof c.field === 'object' && c.field) {
          expect(fields.has((c.field as { customField: string }).customField)).toBe(true);
          continue;
        }
        const pool =
          c.field === 'status'
            ? states
            : c.field === 'type'
              ? types
              : c.field === 'labels'
                ? labels
                : null;
        if (pool) for (const v of c.values ?? []) expect(pool.has(String(v))).toBe(true);
      }
    }

    it('names are unique within each section', () => {
      expect(states.size).toBe(d.states.length);
      expect(types.size).toBe(d.issueTypes.length);
      expect(fields.size).toBe(d.customFields?.length ?? 0);
    });

    it('has one default issue type at most', () => {
      expect(d.issueTypes.filter((t) => t.isDefault).length).toBeLessThanOrEqual(1);
    });

    it('custom fields scope to defined types and select fields carry options', () => {
      for (const f of d.customFields ?? []) {
        if (f.issueType) expect(types.has(f.issueType)).toBe(true);
        if (f.fieldType === 'select' || f.fieldType === 'multi_select') {
          expect((f.options?.length ?? 0) > 0).toBe(true);
        }
      }
    });

    it('views reference defined names', () => {
      for (const v of d.views ?? []) {
        checkFilters(v.filters);
        for (const p of v.display.properties ?? []) {
          if (typeof p === 'object') expect(fields.has(p.customField)).toBe(true);
        }
        const dateField = v.display.calendarDateField;
        if (typeof dateField === 'object') {
          const f = fields.get(dateField.customField);
          expect(['date', 'datetime', 'datetime_range']).toContain(f?.fieldType ?? '');
        }
      }
    });

    it('dashboard widgets reference defined names and fit the grid', () => {
      const views = new Set((d.views ?? []).map((v) => v.name));
      for (const board of d.dashboards ?? []) {
        for (const w of board.layout) {
          checkFilters(w.filters);
          if (w.type === 'view') expect(views.has(w.view ?? '')).toBe(true);
          expect(w.x + w.w).toBeLessThanOrEqual(12);
          expect(w.w).toBeGreaterThanOrEqual(2);
          expect(w.h).toBeGreaterThanOrEqual(2);
        }
      }
    });

    it('navigation references defined views and types', () => {
      const views = new Set((d.views ?? []).map((v) => v.name));
      for (const g of d.navigation ?? []) {
        for (const item of g.items) {
          expect(!!item.view !== !!item.newIssueType).toBe(true);
          if (item.view) expect(views.has(item.view)).toBe(true);
          if (item.newIssueType) expect(types.has(item.newIssueType)).toBe(true);
        }
      }
    });

    it('calendar names a defined type and a datetime field', () => {
      if (!d.calendar) return;
      expect(types.has(d.calendar.issueType)).toBe(true);
      const f = fields.get(d.calendar.dateField);
      expect(['datetime', 'datetime_range']).toContain(f?.fieldType ?? '');
    });

    it('actions reference defined names', () => {
      for (const a of d.actions ?? []) {
        checkFilters(a.condition);
        if (a.effect.state) expect(states.has(a.effect.state)).toBe(true);
        if (a.effect.type) expect(types.has(a.effect.type)).toBe(true);
        for (const l of a.effect.labels ?? []) expect(labels.has(l)).toBe(true);
      }
    });
  });
}
