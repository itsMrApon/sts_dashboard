/** What each kind of agent request means, in plain words. Unknown tools fall back to their stored title. */
export const AGENT_ACTION_LABEL: Record<string, string> = {
  propose_lead_match: 'Lead match',
  draft_reply: 'Send a reply',
  draft_email_to_lead: 'Email a lead',
  propose_answer: 'Save an answer to a customer question',
  propose_business_description: 'Update your business description',
  propose_connection: 'Add a connection',
  import_n8n_workflow: 'Import an n8n workflow',
  act_on_connection: 'Run an action on a connection',
  set_service_on: 'Turn a website service on or off',
  create_assistant: 'Create an AI assistant',
  set_service_assistant: 'Pick the assistant that runs a service',
  update_assistant: 'Edit an assistant',
  set_chat_greeting: 'Change the chat greeting',
  set_form_questions: 'Change the form’s questions',
  update_tour: 'Edit the business tour',
}

/** Requests whose email the creator may edit before approving (payload carries `subject` and `body`). */
export const EDITABLE_EMAIL_TOOLS = new Set(['propose_lead_match'])
