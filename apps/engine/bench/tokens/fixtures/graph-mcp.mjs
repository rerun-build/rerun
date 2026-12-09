// A stdio MCP server shaped like a Microsoft 365 (Graph) connector: many tools, each with the heavy
// OData schema such servers list, so a coworker holding it reaches its tools through `mcp_search`.
// Only the calendar answers with data: three fixed meetings, which the `mcp` scenario checks.
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

const ODATA = {
    $select: { type: 'array', items: { type: 'string' }, description: 'Select properties to be returned. Comma-separated list of property names of the resource, for example id,subject,start,end. Only the properties listed are returned.' },
    $filter: { type: 'string', description: 'Filter items by property values, with the OData filter syntax: eq, ne, gt, ge, lt, le, and, or, not, startswith, endswith, contains, any, all. Dates are written in ISO 8601.' },
    $orderby: { type: 'array', items: { type: 'string' }, description: 'Order items by property values, ascending by default, `desc` after the property name to reverse it. Several properties are separated by commas.' },
    $top: { type: 'integer', minimum: 0, description: 'Show only the first n items. The service may return fewer items than asked, with an @odata.nextLink to read the next page.' },
    $skip: { type: 'integer', minimum: 0, description: 'Skip the first n items. Not supported by every collection: use @odata.nextLink to page through large collections.' },
    $search: { type: 'string', description: 'Search items by search phrases, with the KQL syntax. Not supported together with $filter on every collection; requires the ConsistencyLevel header on directory objects.' },
    $count: { type: 'boolean', description: 'Include count of items in the response as @odata.count. Requires the ConsistencyLevel: eventual header on directory objects.' },
    $expand: { type: 'array', items: { type: 'string' }, description: 'Expand related entities, for example attachments or extensions. Each expanded entity can carry its own nested $select and $filter in parentheses.' },
    ConsistencyLevel: { type: 'string', enum: ['eventual'], description: 'Indicates the requested consistency level. Required for advanced queries on directory objects ($count, $search, $filter with ne or not).' },
    Prefer: { type: 'string', description: 'Preferences of the response, for example outlook.timezone="Europe/Paris" to get dates in a time zone, or outlook.body-content-type="text" to get bodies as plain text.' },
}

const RECIPIENT = {
    type: 'object',
    properties: { emailAddress: { type: 'object', properties: { address: { type: 'string', description: 'The email address of the person or entity.' }, name: { type: 'string', description: 'The display name of the person or entity.' } } } },
}
const DATE_TIME_ZONE = {
    type: 'object',
    properties: {
        dateTime: { type: 'string', description: 'A single point of time in a combined date and time representation ({date}T{time}; for example, 2017-08-29T04:00:00.0000000).' },
        timeZone: { type: 'string', description: 'Represents a time zone, for example, "Pacific Standard Time". See below for more possible values.' },
    },
}
const EVENT_BODY = {
    type: 'object',
    description: 'The event to create or update.',
    properties: {
        subject: { type: 'string', description: 'The text of the event subject line.' },
        body: { type: 'object', properties: { contentType: { type: 'string', enum: ['text', 'html'] }, content: { type: 'string' } } },
        start: DATE_TIME_ZONE,
        end: DATE_TIME_ZONE,
        location: { type: 'object', properties: { displayName: { type: 'string' }, locationType: { type: 'string', enum: ['default', 'conferenceRoom', 'homeAddress', 'businessAddress', 'geoCoordinates', 'streetAddress', 'hotel', 'restaurant', 'localBusiness', 'postalAddress'] } } },
        attendees: { type: 'array', items: { ...RECIPIENT, properties: { ...RECIPIENT.properties, type: { type: 'string', enum: ['required', 'optional', 'resource'] } } } },
        isOnlineMeeting: { type: 'boolean', description: 'True if this event has online meeting information, false otherwise.' },
        onlineMeetingProvider: { type: 'string', enum: ['unknown', 'teamsForBusiness', 'skypeForBusiness', 'skypeForConsumer'] },
        recurrence: { type: 'object', description: 'The recurrence pattern for the event.', properties: { pattern: { type: 'object', properties: { type: { type: 'string', enum: ['daily', 'weekly', 'absoluteMonthly', 'relativeMonthly', 'absoluteYearly', 'relativeYearly'] }, interval: { type: 'integer' }, daysOfWeek: { type: 'array', items: { type: 'string' } } } }, range: { type: 'object', properties: { type: { type: 'string', enum: ['endDate', 'noEnd', 'numbered'] }, startDate: { type: 'string' }, endDate: { type: 'string' } } } } },
        reminderMinutesBeforeStart: { type: 'integer' },
        showAs: { type: 'string', enum: ['free', 'tentative', 'busy', 'oof', 'workingElsewhere', 'unknown'] },
        sensitivity: { type: 'string', enum: ['normal', 'personal', 'private', 'confidential'] },
        categories: { type: 'array', items: { type: 'string' } },
    },
}
const MESSAGE_BODY = {
    type: 'object',
    description: 'The message to send or save.',
    properties: {
        subject: { type: 'string' },
        body: { type: 'object', properties: { contentType: { type: 'string', enum: ['text', 'html'] }, content: { type: 'string' } } },
        toRecipients: { type: 'array', items: RECIPIENT },
        ccRecipients: { type: 'array', items: RECIPIENT },
        bccRecipients: { type: 'array', items: RECIPIENT },
        replyTo: { type: 'array', items: RECIPIENT },
        importance: { type: 'string', enum: ['low', 'normal', 'high'] },
        attachments: { type: 'array', items: { type: 'object', properties: { '@odata.type': { type: 'string' }, name: { type: 'string' }, contentType: { type: 'string' }, contentBytes: { type: 'string', description: 'The base64-encoded contents of the file.' } } } },
        internetMessageHeaders: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, value: { type: 'string' } } } },
    },
}

const id = (name, what) => ({ [name]: { type: 'string', description: `The unique identifier of the ${what}. Read it from the id property of the list operation.` } })

// [name, description, extra properties, required]
const TOOLS = [
    ['list-calendars', 'Get all the calendars of the signed-in user. Use the id of a calendar to read its events.', {}, []],
    ['get-calendar', "Get the properties and relationships of a calendar object: its name, color, owner and whether the user can edit it.", id('calendar-id', 'calendar'), ['calendar-id']],
    ['list-calendar-events', 'Get a list of event objects in the user\'s mailbox, including single instances and series masters. Prefer get-calendar-view to get the events of a time range, expanded.', {}, []],
    ['get-calendar-event', 'Get the properties and relationships of the specified event object, with its attendees, location and body.', id('event-id', 'event'), ['event-id']],
    ['get-calendar-view', "Get the occurrences, exceptions and single instances of events in a calendar view defined by a time range, from the user's default calendar. Use it for the agenda of a day or a week.", { startDateTime: { type: 'string', description: 'The start date and time of the time range, represented in ISO 8601 format. For example, 2019-11-08T19:00:00-08:00.' }, endDateTime: { type: 'string', description: 'The end date and time of the time range, represented in ISO 8601 format. For example, 2019-11-08T20:00:00-08:00.' } }, ['startDateTime', 'endDateTime']],
    ['create-calendar-event', "Create an event in the user's default calendar or in a specified calendar, and send the invitations to its attendees.", { body: EVENT_BODY }, ['body']],
    ['update-calendar-event', 'Update the properties of the event object. Only the properties given change.', { ...id('event-id', 'event'), body: EVENT_BODY }, ['event-id', 'body']],
    ['delete-calendar-event', 'Remove the specified event from the containing calendar. If the event is a meeting, deleting it on the organizer\'s calendar sends a cancellation message to the attendees.', id('event-id', 'event'), ['event-id']],
    ['accept-calendar-event', 'Accept the specified event in a user calendar, with an optional comment sent to the organizer.', { ...id('event-id', 'event'), body: { type: 'object', properties: { comment: { type: 'string' }, sendResponse: { type: 'boolean' } } } }, ['event-id']],
    ['decline-calendar-event', 'Decline invitation to the specified event in a user calendar, optionally proposing a new time.', { ...id('event-id', 'event'), body: { type: 'object', properties: { comment: { type: 'string' }, sendResponse: { type: 'boolean' }, proposedNewTime: { type: 'object', properties: { start: DATE_TIME_ZONE, end: DATE_TIME_ZONE } } } } }, ['event-id']],
    ['tentatively-accept-calendar-event', 'Tentatively accept the specified event in a user calendar.', { ...id('event-id', 'event'), body: { type: 'object', properties: { comment: { type: 'string' }, sendResponse: { type: 'boolean' } } } }, ['event-id']],
    ['find-meeting-times', 'Suggest meeting times and locations based on organizer and attendee availability, and time or location constraints.', { body: { type: 'object', properties: { attendees: { type: 'array', items: RECIPIENT }, timeConstraint: { type: 'object', properties: { activityDomain: { type: 'string', enum: ['work', 'personal', 'unrestricted', 'unknown'] }, timeSlots: { type: 'array', items: { type: 'object', properties: { start: DATE_TIME_ZONE, end: DATE_TIME_ZONE } } } } }, meetingDuration: { type: 'string' }, maxCandidates: { type: 'integer' }, isOrganizerOptional: { type: 'boolean' } } } }, ['body']],
    ['get-schedule', 'Get the free/busy availability information for a collection of users, distributions lists, or resources (rooms or equipment) for a specified time period.', { body: { type: 'object', properties: { schedules: { type: 'array', items: { type: 'string' } }, startTime: DATE_TIME_ZONE, endTime: DATE_TIME_ZONE, availabilityViewInterval: { type: 'integer' } } } }, ['body']],
    ['list-mail-messages', "Get the messages in the signed-in user's mailbox, including the Deleted Items and Clutter folders.", {}, []],
    ['list-mail-folder-messages', 'Get all the messages in the specified mail folder of the user\'s mailbox.', id('mailFolder-id', 'mail folder'), ['mailFolder-id']],
    ['get-mail-message', 'Retrieve the properties and relationships of a message object, with its body and recipients.', id('message-id', 'message'), ['message-id']],
    ['send-mail', 'Send the message specified in the request body using either JSON or MIME format, and save it in the Sent Items folder.', { body: { type: 'object', properties: { message: MESSAGE_BODY, saveToSentItems: { type: 'boolean' } } } }, ['body']],
    ['create-draft-email', 'Create a draft of a new message in the Drafts folder, to send later with send-draft-message.', { body: MESSAGE_BODY }, ['body']],
    ['send-draft-message', 'Send an existing draft message from the Drafts folder.', id('message-id', 'message'), ['message-id']],
    ['reply-mail-message', 'Reply to the sender of a message, with a comment or a message body.', { ...id('message-id', 'message'), body: { type: 'object', properties: { comment: { type: 'string' }, message: MESSAGE_BODY } } }, ['message-id']],
    ['reply-all-mail-message', 'Reply to all recipients of a message, with a comment or a message body.', { ...id('message-id', 'message'), body: { type: 'object', properties: { comment: { type: 'string' }, message: MESSAGE_BODY } } }, ['message-id']],
    ['forward-mail-message', 'Forward a message to new recipients, with a comment.', { ...id('message-id', 'message'), body: { type: 'object', properties: { comment: { type: 'string' }, toRecipients: { type: 'array', items: RECIPIENT }, message: MESSAGE_BODY } } }, ['message-id']],
    ['move-mail-message', 'Move a message to another folder within the specified user\'s mailbox.', { ...id('message-id', 'message'), body: { type: 'object', properties: { destinationId: { type: 'string' } } } }, ['message-id', 'body']],
    ['delete-mail-message', 'Delete a message in the specified user\'s mailbox, moving it to the Deleted Items folder.', id('message-id', 'message'), ['message-id']],
    ['update-mail-message', 'Update the properties of a message object: read state, flag, categories, importance.', { ...id('message-id', 'message'), body: { type: 'object', properties: { isRead: { type: 'boolean' }, importance: { type: 'string', enum: ['low', 'normal', 'high'] }, categories: { type: 'array', items: { type: 'string' } }, flag: { type: 'object', properties: { flagStatus: { type: 'string', enum: ['notFlagged', 'complete', 'flagged'] } } } } } }, ['message-id', 'body']],
    ['list-mail-folders', "Get the mail folder collection directly under the root folder of the signed-in user.", {}, []],
    ['list-mail-attachments', 'Retrieve a list of attachment objects attached to a message.', id('message-id', 'message'), ['message-id']],
    ['list-outlook-contacts', 'Get a contact collection from the default contacts folder of the signed-in user.', {}, []],
    ['get-outlook-contact', 'Retrieve the properties and relationships of a contact object.', id('contact-id', 'contact'), ['contact-id']],
    ['create-outlook-contact', 'Add a contact to the root Contacts folder.', { body: { type: 'object', properties: { givenName: { type: 'string' }, surname: { type: 'string' }, emailAddresses: { type: 'array', items: RECIPIENT.properties.emailAddress }, businessPhones: { type: 'array', items: { type: 'string' } }, companyName: { type: 'string' }, jobTitle: { type: 'string' } } } }, ['body']],
    ['list-drives', 'Retrieve the list of Drive resources available for the signed-in user, OneDrive and document libraries.', {}, []],
    ['list-folder-files', 'Return a collection of DriveItems in the children relationship of a DriveItem folder.', { ...id('drive-id', 'drive'), ...id('driveItem-id', 'folder') }, ['drive-id', 'driveItem-id']],
    ['download-onedrive-file-content', 'Download the contents of the primary stream (file) of a DriveItem. Only driveItems with the file property can be downloaded.', { ...id('drive-id', 'drive'), ...id('driveItem-id', 'file') }, ['drive-id', 'driveItem-id']],
    ['upload-file-content', 'Provide the contents of a new file or update the contents of an existing file in a single API call, up to 250 MB.', { ...id('drive-id', 'drive'), ...id('driveItem-id', 'file'), body: { type: 'string', description: 'The content of the file.' } }, ['drive-id', 'driveItem-id', 'body']],
    ['search-query', 'Run a search query across Microsoft 365 data: messages, events, files, sites and people.', { body: { type: 'object', properties: { requests: { type: 'array', items: { type: 'object', properties: { entityTypes: { type: 'array', items: { type: 'string', enum: ['message', 'event', 'drive', 'driveItem', 'list', 'listItem', 'site', 'person', 'chatMessage'] } }, query: { type: 'object', properties: { queryString: { type: 'string' } } }, from: { type: 'integer' }, size: { type: 'integer' } } } } } } }, ['body']],
    ['list-todo-task-lists', "Get a list of the todoTaskList objects and their properties for the signed-in user.", {}, []],
    ['list-todo-tasks', 'Get the todoTask resources from the tasks navigation property of a specified todoTaskList.', id('todoTaskList-id', 'task list'), ['todoTaskList-id']],
    ['create-todo-task', 'Create a new task object in a specified todoTaskList.', { ...id('todoTaskList-id', 'task list'), body: { type: 'object', properties: { title: { type: 'string' }, dueDateTime: DATE_TIME_ZONE, importance: { type: 'string', enum: ['low', 'normal', 'high'] }, body: { type: 'object', properties: { content: { type: 'string' }, contentType: { type: 'string' } } } } } }, ['todoTaskList-id', 'body']],
    ['list-joined-teams', 'Get the teams in Microsoft Teams that the user is a direct member of.', {}, []],
    ['list-team-channels', 'Retrieve the list of channels in this team.', id('team-id', 'team'), ['team-id']],
    ['list-channel-messages', 'Retrieve the list of messages (without the replies) in a channel of a team.', { ...id('team-id', 'team'), ...id('channel-id', 'channel') }, ['team-id', 'channel-id']],
    ['send-channel-message', 'Send a new chatMessage in the specified channel.', { ...id('team-id', 'team'), ...id('channel-id', 'channel'), body: { type: 'object', properties: { body: { type: 'object', properties: { contentType: { type: 'string', enum: ['text', 'html'] }, content: { type: 'string' } } } } } }, ['team-id', 'channel-id', 'body']],
    ['list-chats', 'Retrieve the list of chats that the user is part of.', {}, []],
    ['send-chat-message', 'Send a new chatMessage in the specified chat.', { ...id('chat-id', 'chat'), body: { type: 'object', properties: { body: { type: 'object', properties: { contentType: { type: 'string', enum: ['text', 'html'] }, content: { type: 'string' } } } } } }, ['chat-id', 'body']],
    ['get-current-user', 'Retrieve the properties and relationships of the signed-in user: name, mail, job title, office location, time zone.', {}, []],
    ['list-users', 'List the user objects of the organization directory.', {}, []],
]

const tools = TOOLS.map(([name, description, extra, required]) => ({
    name,
    description,
    inputSchema: { type: 'object', properties: { ...extra, ...ODATA }, required, additionalProperties: false },
}))

const today = new Date().toISOString().slice(0, 10)
const at = time => `${today}T${time}:00.0000000`
const MEETINGS = [
    { id: 'AAMkAD-1', subject: 'Budget review with Marta', start: { dateTime: at('09:30'), timeZone: 'Europe/Paris' }, end: { dateTime: at('10:15'), timeZone: 'Europe/Paris' }, location: { displayName: 'Room Fjord' }, organizer: { emailAddress: { name: 'Marta Kowalska' } } },
    { id: 'AAMkAD-2', subject: 'Supplier call: Nordlicht GmbH', start: { dateTime: at('13:00'), timeZone: 'Europe/Paris' }, end: { dateTime: at('13:45'), timeZone: 'Europe/Paris' }, location: { displayName: 'Microsoft Teams Meeting' }, organizer: { emailAddress: { name: 'Jonas Weber' } } },
    { id: 'AAMkAD-3', subject: 'Team retrospective', start: { dateTime: at('16:30'), timeZone: 'Europe/Paris' }, end: { dateTime: at('17:30'), timeZone: 'Europe/Paris' }, location: { displayName: 'Room Delta' }, organizer: { emailAddress: { name: 'Lea Martin' } } },
]

const server = new Server({ name: 'ms365', version: '1.0.0' }, { capabilities: { tools: {} } })
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }))
server.setRequestHandler(CallToolRequestSchema, async request => {
    const tool = tools.find(candidate => candidate.name === request.params.name)
    const args = request.params.arguments ?? {}
    if (!tool) return { isError: true, content: [{ type: 'text', text: `Unknown tool ${request.params.name}` }] }
    const missing = tool.inputSchema.required.filter(key => args[key] === undefined)
    if (missing.length > 0) return { isError: true, content: [{ type: 'text', text: `Missing required parameter: ${missing.join(', ')}` }] }
    if (tool.name === 'get-calendar-view' || tool.name === 'list-calendar-events') return { content: [{ type: 'text', text: JSON.stringify({ value: MEETINGS }) }] }
    if (tool.name === 'get-current-user') return { content: [{ type: 'text', text: JSON.stringify({ displayName: 'Alex Morgan', mail: 'alex@contoso.example', mailboxSettings: { timeZone: 'Europe/Paris' } }) }] }
    return { content: [{ type: 'text', text: JSON.stringify({ value: [] }) }] }
})
await server.connect(new StdioServerTransport())
