import type { TemplateDefinition, TemplateFilterSet } from '../registry';

// The One-Man Agency Dashboard, reproduced from the Notion template of the same name:
// https://elemental-accordion-08e.notion.site/The-One-Man-Agency-Dashboard-30eedf44cfc580318adecea46f571145
//
// The Notion page is one dashboard over six databases: Projects, Clients, Tasks,
// Notes, References and Meetings. A project here holds one kind of record, so each
// database becomes an issue type and each database's properties become custom
// fields scoped to that type. Where a property exists in Notion as a built-in, the
// built-in is used: Status is the state, Priority is the priority, Start / End Date
// and Due Date are startDate / dueDate. Every Notion section is a saved view with
// the same name and columns, the page's left column (Quick Action, Navigation,
// Others) is the sidebar navigation, and the dashboard lays the sections out in the
// page's order: Finance Overview, Projects Timeline, Clients Overview, Tasks To-Do,
// Notes Overview, Meetings.
//
// Names, statuses, options and descriptions are the Notion ones, unchanged. Where
// the same property appears in several databases (Project, Clients, Meeting, Notes)
// the field is project-wide, because a custom field's name is unique per project.

const projects: TemplateFilterSet = {
  conditions: [{ field: 'type', op: 'is', values: ['Project'] }],
};

const clients: TemplateFilterSet = {
  conditions: [{ field: 'type', op: 'is', values: ['Client'] }],
};

const tasks: TemplateFilterSet = {
  conditions: [{ field: 'type', op: 'is', values: ['Task'] }],
};

const notes: TemplateFilterSet = {
  conditions: [{ field: 'type', op: 'is', values: ['Note'] }],
};

const meetings: TemplateFilterSet = {
  conditions: [{ field: 'type', op: 'is', values: ['Meeting'] }],
};

// The Finance Overview counts the Project cards by payment (Zescorp,
// payments-timesheet-viewers.patch): paid once someone presses Paid on the card,
// otherwise overdue after its due date, pending before it.
function payment(value: 'pending' | 'overdue' | 'paid'): TemplateFilterSet {
  return {
    conditions: [
      { field: 'type', op: 'is', values: ['Project'] },
      { field: 'payment', op: 'is', values: [value] },
    ],
  };
}

export const oneManAgencyDashboard: TemplateDefinition = {
  id: 'one-man-agency-dashboard',
  version: 3,
  name: 'The One-Man Agency Dashboard',
  description:
    'An all-in-one operating dashboard for a one-person agency: projects, clients, ' +
    'tasks, notes, references, meetings and finances, connected in one place.',
  category: 'marketing',
  project: {
    key: 'MKT',
    name: 'Marketing',
    description: 'The One-Man Agency Dashboard.',
    features: {
      dashboards: true,
      subtasks: true,
      initiatives: false,
      cycles: false,
      notes: false,
      documents: false,
    },
  },

  // Status, as the Notion databases show it.
  states: [
    { name: 'Pitch', stateType: 'pitch', color: '#a855f7' },
    { name: 'Inbox', stateType: 'unstarted', color: '#eab308' },
    { name: 'To-Do', stateType: 'unstarted', color: '#6b7280' },
    { name: 'In progress', stateType: 'started', color: '#3b82f6' },
    { name: 'Completed', stateType: 'completed', color: '#22c55e' },
  ],

  // One type per Notion database, in Quick Action order. Task is the default.
  issueTypes: [
    { name: 'Task', color: '#22c55e', isDefault: true },
    { name: 'Project', color: '#8b5cf6' },
    { name: 'Reference', color: '#14b8a6' },
    { name: 'Meeting', color: '#f97316' },
    { name: 'Client', color: '#0ea5e9' },
    { name: 'Note', color: '#eab308' },
  ],

  customFields: [
    // Shared across databases (Notion relations), project-wide.
    { name: 'Project', fieldType: 'text' },
    { name: 'Clients', fieldType: 'text' },
    { name: 'Meeting', fieldType: 'text' },
    { name: 'Notes', fieldType: 'markdown', showInBody: true },

    // Projects: Status, Priority, Start / End Date are built-ins; Tasks are the
    // sub-items of the project.
    { name: 'Progress', fieldType: 'number', issueType: 'Project' },

    // Clients: Client Name is the title.
    { name: 'Email', fieldType: 'text', issueType: 'Client' },
    { name: 'Phone', fieldType: 'text', issueType: 'Client' },
    { name: 'Address', fieldType: 'text', issueType: 'Client' },
    { name: 'Client Since', fieldType: 'date', issueType: 'Client' },
    { name: 'Amount', fieldType: 'number', issueType: 'Client' },
    {
      name: 'Payment Status',
      fieldType: 'select',
      issueType: 'Client',
      options: ['Pending', 'Overdue', 'Paid'],
    },
    { name: 'Last Contact', fieldType: 'date', issueType: 'Client' },
    { name: 'Next Meeting', fieldType: 'date', issueType: 'Client' },
    {
      name: 'Process Status',
      fieldType: 'select',
      issueType: 'Client',
      options: ['Lead', 'Proposal Sent', 'Negotiation', 'In progress'],
    },
    { name: 'Incomes', fieldType: 'number', issueType: 'Client' },

    // Tasks: Name is the title; Due Date, Status, Priority are built-ins; Project is
    // the shared field above and the parent item.
    { name: 'Complete', fieldType: 'boolean', issueType: 'Task' },

    // Notes: Name is the title; Status is built-in.
    {
      name: 'Tags',
      fieldType: 'multi_select',
      issueType: 'Note',
      options: ['Meeting', 'Project', 'Team', 'Client', 'Finance', 'Marketing'],
    },

    // References (Resources): Name is the title.
    { name: 'URL', fieldType: 'url', issueType: 'Reference' },

    // Meetings: Name is the title; Clients and Notes are the shared fields above.
    { name: 'Date', fieldType: 'datetime', issueType: 'Meeting' },
  ],

  // The Navigation and Others pages of the Notion sidebar, in their order, then the
  // section views the dashboard embeds.
  views: [
    {
      name: 'Projects & Tasks',
      icon: 'layers',
      filters: { conditions: [{ field: 'type', op: 'is', values: ['Project', 'Task'] }] },
      display: {
        layout: 'table',
        group: 'type',
        sort: { field: 'dueDate', dir: 'asc' },
        properties: ['status', 'priority', 'startDate', 'dueDate', { customField: 'Project' }],
      },
    },
    {
      name: 'Resources & Notes',
      icon: 'post',
      filters: { conditions: [{ field: 'type', op: 'is', values: ['Note', 'Reference'] }] },
      display: {
        layout: 'table',
        group: 'type',
        sort: { field: 'updated', dir: 'desc' },
        properties: [
          'status',
          { customField: 'Tags' },
          { customField: 'URL' },
          { customField: 'Project' },
          { customField: 'Meeting' },
        ],
      },
    },
    {
      name: 'Meetings',
      icon: 'calendar',
      filters: meetings,
      display: {
        layout: 'calendar',
        calendarDateField: { customField: 'Date' },
        properties: [{ customField: 'Clients' }, { customField: 'Date' }],
      },
    },
    {
      name: 'Clients',
      icon: 'user',
      filters: clients,
      display: {
        layout: 'table',
        group: 'none',
        sort: { field: 'title', dir: 'asc' },
        properties: [
          { customField: 'Process Status' },
          { customField: 'Address' },
          { customField: 'Email' },
          { customField: 'Phone' },
          { customField: 'Amount' },
          { customField: 'Payment Status' },
          { customField: 'Client Since' },
        ],
      },
    },
    {
      name: 'Finance Tracker',
      icon: 'list',
      filters: projects,
      display: {
        layout: 'table',
        group: 'none',
        sort: { field: 'created', dir: 'desc' },
        properties: ['status', 'startDate', 'dueDate', 'payment'],
      },
    },
    {
      name: 'Backend',
      icon: 'inbox',
      display: {
        layout: 'table',
        group: 'type',
        sort: { field: 'created', dir: 'desc' },
        properties: ['id', 'status', 'priority', 'dueDate', 'created', 'updated'],
      },
    },
    {
      name: 'Projects Timeline',
      icon: 'clock',
      filters: projects,
      display: {
        layout: 'timeline',
        timelineScale: 'month',
        sort: { field: 'startDate', dir: 'asc' },
        properties: ['status', 'priority', 'startDate', 'dueDate', { customField: 'Clients' }],
      },
    },
    {
      name: 'Clients Overview',
      icon: 'user',
      filters: clients,
      display: {
        layout: 'table',
        group: 'none',
        sort: { field: 'title', dir: 'asc' },
        properties: [
          { customField: 'Process Status' },
          { customField: 'Address' },
          { customField: 'Email' },
          { customField: 'Amount' },
          { customField: 'Payment Status' },
          { customField: 'Client Since' },
          { customField: 'Phone' },
          { customField: 'Project' },
          { customField: 'Last Contact' },
          { customField: 'Next Meeting' },
          { customField: 'Incomes' },
          { customField: 'Meeting' },
        ],
      },
    },
    {
      name: 'Tasks To-Do',
      icon: 'check',
      filters: tasks,
      display: {
        layout: 'table',
        group: 'none',
        sort: { field: 'priority', dir: 'desc' },
        properties: [
          'priority',
          { customField: 'Project' },
          'status',
          'dueDate',
          { customField: 'Complete' },
        ],
      },
    },
    {
      name: 'Notes Overview',
      icon: 'post',
      filters: notes,
      display: {
        layout: 'table',
        group: 'none',
        sort: { field: 'updated', dir: 'desc' },
        properties: [
          'status',
          { customField: 'Tags' },
          { customField: 'Project' },
          { customField: 'Meeting' },
        ],
      },
    },
  ],

  // The dashboard is the Notion page: Finance Overview, then each section in the
  // page's order, with the page's own descriptions as widget titles.
  dashboards: [
    {
      name: 'The One-Man Agency Dashboard',
      layout: [
        // Finance Overview
        { type: 'stat', x: 0, y: 0, w: 3, h: 3, title: 'Clients', filters: projects },
        {
          type: 'stat',
          x: 3,
          y: 0,
          w: 3,
          h: 3,
          title: 'Pending',
          filters: payment('pending'),
        },
        {
          type: 'stat',
          x: 6,
          y: 0,
          w: 3,
          h: 3,
          title: 'Overdue',
          filters: payment('overdue'),
        },
        { type: 'stat', x: 9, y: 0, w: 3, h: 3, title: 'Paid', filters: payment('paid') },
        {
          type: 'view',
          x: 0,
          y: 3,
          w: 12,
          h: 9,
          title: 'Finance Overview',
          view: 'Finance Tracker',
        },
        // Projects Timeline
        {
          type: 'view',
          x: 0,
          y: 12,
          w: 12,
          h: 11,
          title: 'Projects Timeline',
          view: 'Projects Timeline',
        },
        // Clients Overview
        {
          type: 'view',
          x: 0,
          y: 23,
          w: 12,
          h: 10,
          title: 'Clients Overview',
          view: 'Clients Overview',
        },
        // Tasks To-Do
        {
          type: 'view',
          x: 0,
          y: 33,
          w: 12,
          h: 10,
          title:
            'Tasks To-Do — Focus on what matters next with prioritized tasks linked directly to your projects.',
          view: 'Tasks To-Do',
        },
        // Notes Overview
        {
          type: 'view',
          x: 0,
          y: 43,
          w: 12,
          h: 10,
          title:
            'Notes Overview — Store ideas, meeting notes, decisions, and references — always connected to the right context.',
          view: 'Notes Overview',
        },
        // Meetings
        {
          type: 'view',
          x: 0,
          y: 53,
          w: 12,
          h: 12,
          title:
            'Meetings — Plan, track, and review meetings so nothing important gets lost after the call.',
          view: 'Meetings',
        },
      ],
    },
  ],

  // Meetings go to every member's connected Outlook calendar, at their Date.
  calendar: { issueType: 'Meeting', dateField: 'Date', durationMinutes: 60 },

  // The left column of the Notion page, as the project's sidebar.
  navigation: [
    {
      name: 'Quick Action',
      items: [
        { label: 'New Task', icon: 'check', newIssueType: 'Task' },
        { label: 'New Project', icon: 'layers', newIssueType: 'Project' },
        { label: 'New Reference', icon: 'post', newIssueType: 'Reference' },
        { label: 'New Meeting', icon: 'calendar', newIssueType: 'Meeting' },
        { label: 'New Client', icon: 'user', newIssueType: 'Client' },
      ],
    },
    {
      name: 'Navigation',
      items: [
        { label: 'Projects & Tasks', icon: 'layers', view: 'Projects & Tasks' },
        { label: 'Resources & Notes', icon: 'post', view: 'Resources & Notes' },
        { label: 'Meetings', icon: 'calendar', view: 'Meetings' },
        { label: 'Clients', icon: 'user', view: 'Clients' },
        { label: 'Finance Tracker', icon: 'list', view: 'Finance Tracker' },
      ],
    },
    {
      name: 'Others',
      items: [{ label: 'Backend', icon: 'inbox', view: 'Backend' }],
    },
  ],
};
