// `workspaces`: how many client workspaces the end of the trial bills.
type WhiteLabelTrialProps = { organization_id: string; subscription_id: string; workspaces: number }

export type WhiteLabelDomainKind = 'app' | 'pages' | 'email' | 'coworker'

type ClientProfileKind = 'access' | 'ai'

// What an agency does on its way to the white label, then in its console.
export interface WhiteLabelEvents {
    // The free trial of the white label (RER-1149), told apart from a workspace plan's: an organization
    // opened on it, paid its first invoice, cancelled before its end, or had its first invoice refused.
    white_label_trial_started: WhiteLabelTrialProps
    white_label_trial_converted: WhiteLabelTrialProps
    white_label_trial_canceled: WhiteLabelTrialProps
    white_label_trial_failed: WhiteLabelTrialProps
    // The way to it, from the landing to Stripe (RER-1272): the landing's click is a `cta_clicked` with
    // `cta_id` `white_label_start`, plus this one on the price card, the only one that carries the count
    // of workspaces picked. `created` on the form is an account born on the way to it.
    white_label_cta_clicked: { placement: 'pricing'; workspaces: number; locale: string }
    white_label_start_viewed: { account: 'signed_in' | 'created' }
    // Its three screens (RER-2021): the organization, where the person heard of Rerun, its team. What is typed (the
    // name, the detail of a source, an address) is never sent. `existing_account`: a source that was not asked.
    white_label_start_step_viewed: { step: 'organization' | 'source' | 'team' }
    white_label_start_closed: { step: 'organization' | 'source' | 'team'; seconds: number; typed_name: boolean }
    white_label_start_name_checked: { length: number; problem: 'missing' | 'tooLong' | 'characters' | 'invalid' | null }
    white_label_start_continue_blocked: { missing: 'name' | 'kind' | 'name_and_kind' | 'source' }
    white_label_start_organization_submitted: { kind: string }
    white_label_start_open_failed: { error_code: string }
    white_label_source_submitted: { source: string; position: number | null; detail_filled: boolean; seconds: number }
    white_label_start_team_invited: { role: 'admin' | 'member' }
    white_label_start_team_invite_canceled: Record<string, never>
    white_label_start_team_invalid: { reason: 'invalid' | 'own_email' | 'duplicate' }
    white_label_start_team_empty_pressed: Record<string, never>
    white_label_start_team_send_failed: { error_code: string }
    white_label_start_team_sent: { count: number }
    white_label_start_team_skipped: { had_typed: boolean }
    // A Checkout of the white label that expired unpaid. `organization_id` is an ended organization
    // renewing; without it, an agency that never opened one.
    white_label_checkout_abandoned: { checkout_session_id: string; workspaces: number; organization_id?: string }
    // The arrival in a console just opened (RER-2021): its video, the steps of Getting started and the prompt that has
    // an AI app do them. The steps' own events (the brand, a domain live, a client created) say when one is done.
    white_label_welcome_video_shown: Record<string, never>
    white_label_welcome_video_played: Record<string, never>
    white_label_welcome_video_progress: { percent: 25 | 50 | 75 | 100 }
    white_label_welcome_video_closed: { action: 'skip' | 'done' | 'close'; played: boolean; max_percent: number }
    white_label_getting_started_viewed: { source: 'signup' | 'console'; steps_done: number }
    white_label_getting_started_step_clicked: { step: 'brand' | 'domain' | 'client' | 'expert'; steps_done: number; is_current: boolean }
    white_label_ai_banner_copied: { surface: 'banner' | 'card'; steps_done: number }
    white_label_trial_badge_clicked: { days_left: number }
    // The page that makes a client (RER-2021), and the free trial the first one opens. Its name, its logo and the
    // addresses invited are never sent. `before_card`: nothing was taken. `after_card`: the plan runs.
    white_label_new_client_viewed: { first: boolean; trialing: boolean; resumed: boolean }
    white_label_new_client_step_viewed: { step: 'client' | 'regions' | 'ai' }
    white_label_new_client_submitted: { has_logo: boolean; invited: number; region: string | null; ai_region: string }
    white_label_client_created: { first: boolean; invited: number; organization_id: string }
    white_label_client_failed: { stage: 'before_card' | 'after_card'; error_code: string }
    white_label_trial_dialog_opened: { workspaces: number; trial: boolean }
    white_label_trial_dialog_closed: { workspaces: number; trial: boolean }
    white_label_card_form_failed: { reason: string }
    white_label_trial_used_shown: Record<string, never>
    white_label_subscribe_clicked: { workspaces: number }
    white_label_trial_limit_shown: Record<string, never>
    white_label_pay_now_clicked: { from: 'new_client' }
    white_label_client_ready_viewed: { invited: number }
    white_label_ready_next_clicked: { target: 'open' | 'copy_link' | 'back' }
    // The frame of the White Label console (RER-2021): its menu on a phone, a page that failed or was not found, a
    // suspension seen, a change refused with its reason, the way back to the person's own workspace, and the card that
    // connects an AI app.
    console_phone_menu_opened: Record<string, never>
    console_phone_section_opened: { section: string }
    console_page_failed: { page: string }
    console_retry_clicked: { page: string }
    console_workspace_not_found: Record<string, never>
    console_suspended_seen: { cause: 'billing' | 'rerun'; role: 'admin' | 'member' }
    console_suspended_billing_clicked: Record<string, never>
    console_blocked_note_shown: { reason: 'suspended' | 'admin_only'; page: string }
    console_back_to_workspace_clicked: Record<string, never>
    console_ai_card_clicked: Record<string, never>
    console_ai_card_closed: Record<string, never>
    console_credits_use_opened: { use: string }
    console_credits_filtered: { filter: 'all' | 'needs' | 'funded' | 'ownAi' }
    console_credits_history_more: Record<string, never>
    console_credits_buy_opened: { from: 'header' | 'reserve' | 'client' | 'several' }
    console_credits_checkout_started: { dollars: number }
    console_credits_given: { clients: number; credits: number; refused: number }
    console_credits_taken_back: { credits: number; took_less: boolean }
    console_credits_plan_note_shown: { from: 'header' | 'reserve' | 'client' | 'several' }
    console_credits_plan_clicked: Record<string, never>
    // The profiles it gives its clients, `ai` for what their coworkers run on and `access` for what they may open.
    client_profile_created: { kind: ClientProfileKind; from: 'full' | 'standard' | 'use_only' }
    client_profile_saved: { kind: ClientProfileKind }
    client_profile_clients_changed: { kind: ClientProfileKind; clients: number }
    client_profile_default_changed: { kind: ClientProfileKind }
    client_profile_renamed: { kind: ClientProfileKind }
    client_profile_duplicated: { kind: ClientProfileKind }
    client_profile_deleted: { kind: ClientProfileKind }
    client_profile_delete_blocked: { kind: ClientProfileKind }
    // The roles it writes for its clients' people, and who it gives them to.
    org_roles_viewed: Record<string, never>
    org_role_opened: { kind: 'organization' | 'built_in' }
    org_role_created: { start: 'front_desk' | 'account_manager' | 'reviewer' | 'blank' }
    org_role_level_changed: { group: string; level: 'none' | 'read' | 'write' | 'manage' }
    org_role_renamed: Record<string, never>
    org_role_duplicated: Record<string, never>
    org_role_deleted: { people: number }
    org_role_person_added: { role_kind: 'organization'; previous_role_kind: string; via: 'search' }
    org_role_person_reset: { role_kind: string; became: 'member' }
    org_role_info_opened: { group: string }
    white_label_ai_profile_new_clicked: { surface: 'new_client' | 'models_page' }
    white_label_model_preset_created: { from: 'client_form' | 'models_page' }
    // Its Workspaces page, and the page of one client.
    console_workspaces_filtered: { filter: 'all' | 'needs' | 'setup' | 'live' | 'archived' }
    console_workspaces_new_clicked: { full: boolean }
    console_workspaces_limit_shown: { plan: 'trial' | 'paid' }
    console_workspaces_card_action: { action: 'open' | 'resend' | 'copyLink' | 'addCredits' | 'machine' | 'archive' | 'restore' }
    console_client_opening_slow: { from: 'list' | 'client' | 'templates' | 'new_client' }
    client_page_viewed: { status: string; plan: 'trial' | 'paid' }
    client_open_clicked: { status: string }
    client_task_shown: { task: 'get_live' | 'credit' | 'machine' | 'archived' }
    client_task_done: { task: 'get_live' | 'credit' | 'machine' | 'archived' }
    client_menu_action: { action: 'resend' | 'copyLink' | 'takeBack' | 'restart' | 'install' | 'archive' | 'delete' }
    client_credit_added: { credits: number; from: 'task' | 'summary' }
    client_settings_changed: { setting: 'access' | 'ai' | 'ai_data' | 'replays' | 'pro_apps' | 'machine_size'; custom: boolean }
    client_restore_blocked: { reason: 'plan_full' }
    // Its Templates page: who a template is offered to, what was copied from Rerun's library, what was captured, and the
    // clients one was sent to.
    org_templates_viewed: { template_count: number; installed_client_count: number; has_clients: boolean; is_trial: boolean }
    org_template_reach_opened: { reach_kind: string }
    org_template_reach_changed: { from: string; to: string; chosen_count: number }
    rerun_library_opened: { is_trial: boolean; has_clients: boolean }
    rerun_template_added: { rerun_template_slug: string; coworker_count: number; is_trial: boolean }
    org_template_new_opened: { source: 'button' | 'task' | 'library' }
    org_template_captured: { coworker_count: number; is_recapture: boolean }
    org_template_installed: { client_count: number }
    // Its Billing and Apps pages. Checkouts and what Stripe confirmed are told by the server.
    org_billing_viewed: { state: string }
    org_billing_pay_now_clicked: { from: 'bar' | 'band' }
    org_billing_seats_changed: { from: number; to: number; ends_trial: boolean }
    org_billing_portal_opened: { from: 'card_tile' | 'notice' | 'history' }
    org_billing_keep_clicked: Record<string, never>
    org_billing_renew_clicked: Record<string, never>
    org_billing_invoice_opened: { kind: string }
    org_billing_history_more: Record<string, never>
    org_billing_failed_payment_paid: { from: 'notice' | 'history_row' }
    org_trial_end_confirmed: { accepted: boolean }
    org_apps_viewed: { pack: string | null }
    org_apps_interval_changed: { interval: 'monthly' | 'yearly' }
    org_apps_buy_clicked: { pack: string; interval: 'monthly' | 'yearly'; by_hand: boolean }
    apps_offer_contact_clicked: { pack: string; billing: 'monthly' | 'yearly' }
    // Its Team and API pages, and the invitation a teammate opens. Roles in the words of the screen.
    org_team_invite_sent: { role: 'admin' | 'member'; from: 'page' | 'signup' }
    org_team_invite_resent: Record<string, never>
    org_team_invite_cancelled: Record<string, never>
    org_team_role_changed: { role: 'admin' | 'member' }
    org_team_member_removed: { role: 'admin' | 'member' }
    org_invite_viewed: { state: string }
    org_invite_joined: { role: 'admin' | 'member' }
    org_api_tab_viewed: { tab: string }
    org_api_address_copied: { tab: string }
    org_api_command_copied: { tab: string }
    org_api_key_created: { from: 'keys_section' | 'your_code_tab' | 'oauth' | 'prompt'; access: 'read' | 'write'; expiry: string }
    org_api_key_revoked: Record<string, never>
    org_api_prompt_copied: Record<string, never>
    org_api_webhook_created: { events: number }
    org_api_webhook_deleted: Record<string, never>
    // Its Brand page: what a save changed and what the color becomes, a picture refused and why, how the changes were
    // left, the preview turned light or dark, and the theme editor.
    brand_page_viewed: { has_icon: boolean }
    brand_saved: { fields_changed: string[]; has_icon: boolean; color_hex: string | null; color_status: 'ok' | 'adjusted' | 'guarded_error' | 'guarded_waiting' | 'guarded_running' | 'no_color' }
    brand_save_failed: { error: 'failed' | 'validation'; field?: string }
    brand_upload_rejected: { slot: 'icon' | 'full_logo_light' | 'full_logo_dark' | 'signin_image' | 'coworker_image' | 'chief_of_staff_image'; reason: 'wrong_type' | 'not_square' | 'too_small' | 'too_large' | 'unreadable' | 'limit'; width?: number; height?: number }
    brand_unsaved_exit: { action: 'discard' | 'leave_confirmed' | 'stay'; fields_changed: string[] }
    brand_preview_used: { action: 'light' | 'dark' }
    brand_info_opened: { section: string }
    brand_theme_opened: { source: 'theme_block' }
    brand_theme_saved: { sections_changed: ('colors' | 'fonts' | 'shape' | 'advanced_css')[] }
    brand_theme_transfer: { action: 'import' | 'export' }
    // Its expert profile: seen (`from` the page that led there), a section saved, put on the Experts page, taken off.
    expert_profile_viewed: { listing: string; missing: number; from?: string }
    expert_profile_section_saved: { section: string }
    expert_profile_submitted: { plan: string }
    expert_profile_taken_off: Record<string, never>
    // Its Domains page. `live`, `lost` and `removed` come from the server, which is what sees them.
    white_label_domains_viewed: { has_live_domain: boolean }
    white_label_domain_add_submitted: { kind: WhiteLabelDomainKind; result: 'ok' | 'invalid' | 'apex' | 'taken' | 'reserved' | 'already_added' | 'limit' | 'shares_app' | 'failed' }
    white_label_domain_records_copied: { kind: WhiteLabelDomainKind; how: 'field' | 'prompt' | 'handoff_copy' }
    white_label_domain_handoff_opened: { kind: WhiteLabelDomainKind }
    white_label_domain_checked: { kind: WhiteLabelDomainKind; trigger: 'manual' }
    white_label_domain_live: { kind: 'app' | 'pages'; organization_id: string; minutes_since_added: number; via: 'manual' | 'hourly' }
    white_label_domain_lost: { kind: 'app' | 'pages'; organization_id: string }
    white_label_domain_removed: { kind: 'app' | 'pages'; organization_id: string; was_live: boolean }
    white_label_domains_info_opened: { block: string }
    white_label_domains_extras_toggled: { open: boolean }
}
