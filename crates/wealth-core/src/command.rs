//! The command surface itself: every verb this crate answers to, the one
//! dispatch that answers them, and the envelope the answer travels in.
//!
//! Four functions, in the order a command meets them: [`parse`] turns text into
//! a typed [`Command`], [`plan`] answers the ones that need no database,
//! [`dispatch`] runs the rest against a connection, and [`respond`] puts the
//! outcome in the envelope.
//!
//! # Why this is in the library and not in the bin that used to hold it
//!
//! Two callers need this match and there must not be two matches.
//!
//! The first is `bin/wealth_core_cli.rs`, the differential harness's bridge:
//! `scripts/local-sqlite/verbs.mjs` drives it once per spec and compares every
//! answer against the live Postgres RPC. The second is the desktop shell, whose
//! whole Rust surface is ONE `#[tauri::command] wealth_core_invoke(verb,
//! payload)` over this same enum — PHASE3-PLAN D-3, which rejected forty
//! separate Tauri commands for precisely this reason: it *"duplicates the
//! exhaustive dispatch"*, and a verb set that exists twice is a verb set whose
//! two halves agree until the day they do not.
//!
//! The bin cannot be that shared home. `Cargo.toml` puts it behind
//! `required-features = ["cli"]` so the shell cannot ship it, and Cargo never
//! builds a dependency's bin targets in any case. A library module is reachable
//! from both; a bin is reachable from neither the other way round.
//!
//! What stays in the bin is what is genuinely the command line's: argument
//! parsing, stdin and stdout, and the exit code.
//!
//! # The property that must stay singular
//!
//! [`dispatch`] is ONE match with no catch-all arm. Add a variant to [`Command`]
//! and forget to arm it and the crate does not compile — the compiler refusing a
//! verb nobody dispatched. That is the whole of R-10, and it is only a property
//! while there is one match to hold it: a second dispatch elsewhere would each
//! be exhaustive over its own arms and neither would notice the other's gap.
//!
//! # This is not a SQL surface
//!
//! DESIGN.md §6.4: *"There is no command that accepts a SQL string. You cannot
//! bypass what does not exist."* A command is `{"verb": …, "payload": …}`,
//! deserialised by serde into a typed payload. A payload that is not a known
//! verb is refused; a payload with an unrecognised field is refused. Neither
//! refusal touches a connection — [`parse`] runs before anything is opened —
//! and there is no branch anywhere below that concatenates a caller's text into
//! a statement.
//!
//! # The envelope
//!
//! ```text
//! {"ok":true,  "result": …}
//! {"ok":false, "error": {"code": …, "message": …, "hint": …}}
//! ```
//!
//! A refusal is an ANSWER and rides in that second shape with `ok:false`. A
//! storage fault is not an answer: [`respond`] returns `Err` for it, and each
//! caller shows it out by its own door — a non-zero exit and a line on stderr
//! for the CLI, a rejected promise for the shell. The harness relies on the
//! distinction (`lib/verb-sqlite.mjs`: *"A non-zero exit is a FAULT, never a
//! refusal"*) and so does the seam: a refusal's `message` is the prose the user
//! reads, so it must not be prefixed, wrapped or re-worded on its way out.
//!
//! # Why [`parse`] takes text rather than a `serde_json::Value`
//!
//! Because the two are not the same refusal. `from_str` reports the line and
//! column of the offending byte and `from_value` cannot, so a second entry
//! point would put two different `message` strings on the wire for one mistake.
//! Which one the shell sends is a decision about the wire rather than a
//! convenience, and it belongs to the commit that gives the shell a caller.

use serde::{Deserialize, Serialize};

use crate::admission::{
    plan_account_identifier_match, plan_account_identifiers, plan_category_admission,
    plan_cleared_flag, plan_feed_overlap, plan_statement_bank_balance, plan_statement_duplicates,
    PlanAccountIdentifierMatch, PlanAccountIdentifiers, PlanCategoryAdmission, PlanClearedFlag,
    PlanFeedOverlap, PlanStatementBankBalance, PlanStatementDuplicates,
};
use crate::error::CoreError;
use crate::verbs::{
    account_balances, apply_category_to_uncategorized, apply_investment_prices,
    archive_transactions_before,
    clear_expected_say, clear_forecast_adjustment, clear_transfer_links, close_account,
    collect_backup, create_expected_item, delete_expected_item, list_expected_items,
    list_expected_says, set_expected_say, update_expected_item,
    record_investment_event, import_investment_events, move_investment_event_date, delete_investment_event, delete_investment_events, record_investment_price, import_investment_prices, list_investment_events, list_investment_prices,
    confirm_transaction_categories, create_account, create_budget, create_categories,
    create_category, create_custom_report, create_goal, create_investment, create_transaction,
    create_transfer_counterpart, delete_budget,
    delete_category, delete_custom_report, delete_goal, delete_investment, delete_transaction,
    delete_unused_categories, dismiss_suggestion, finalize_reconciliation, finalize_user_restore,
    import_bank_transactions,
    import_transactions,
    link_bank_account_snap, link_split_line_transfer, link_transfer_pair, list_accounts,
    list_budgets, list_categories, list_closed_accounts, list_custom_reports, list_goals,
    list_investments,
    list_forecast_adjustments,
    list_suggestion_dismissals,
    list_transaction_splits, list_transactions, load_boot, merge_categories, merge_category_group, read_preferences,
    repair_claimed_transfer, repoint_transfer, restore_backup, restore_suggestion,
    restore_user_chunk, seed_categories,
    set_forecast_adjustment,
    set_transaction_splits_with_legs, set_transactions_archived, set_transactions_cleared,
    suggest_category_to_uncategorized,
    splits_for, unarchive_account, update_account, update_budget, update_category,
    update_custom_report,
    update_goal, update_investment, update_transaction, user_financial_data_is_empty,
    verify_integrity,
    wipe_user_financial_data, write_preferences,
    ApplyCategoryToUncategorized, ApplyInvestmentPrices, ArchiveTransactionsBefore,
    ClearForecastAdjustment, ClearTransferLinks, CloseAccount, CreateExpectedItem,
    DeleteExpectedRow, SetExpectedSay, UpdateExpectedItem,
    RecordInvestmentEvent, ImportInvestmentEvents, MoveInvestmentEventDate, DeleteInvestmentEvent, DeleteInvestmentEvents, RecordInvestmentPrice, ImportInvestmentPrices, ListInvestmentEvents, ListInvestmentPrices,
    CollectBackup, ConfirmTransactionCategories,
    CreateAccount, CreateBudget, CreateCategories, CreateCategory, CreateCustomReport,
    CreateGoal, CreateTransaction,
    CreateInvestment, CreateTransferCounterpart, DeleteBudget, DeleteCategory,
    DeleteCustomReport, DeleteGoal,
    DeleteInvestment, DeleteTransaction,
    DeleteUnusedCategories, DismissSuggestion, FinalizeReconciliation, FinalizeUserRestore,
    ImportBankTransactions, ImportTransactions, LinkBankAccountSnap, LinkSplitLineTransfer,
    LinkTransferPair, MergeCategories, MergeCategoryGroup, OwnedRead, ReadPreferences, RepairClaimedTransfer,
    RepointTransfer,
    RestoreBackup, RestoreSuggestion,
    RestoreUserChunk,
    SeedCategories, SetForecastAdjustment,
    SetTransactionSplitsWithLegs, SetTransactionsArchived, SetTransactionsCleared,
    SuggestCategoryToUncategorized,
    SplitsFor, UnarchiveAccount, UpdateAccount, UpdateBudget,
    UpdateCategory, UpdateCustomReport, UpdateGoal, UpdateInvestment, UpdateTransaction,
    UserFinancialDataIsEmpty,
    VerifyIntegrity,
    WipeUserFinancialData, WritePreferences,
    delete_attachment, list_attachments, DeleteAttachment,
    delete_transaction_for_good, empty_trash, list_ledger_history, LedgerHistoryRead, list_import_run_rows, list_import_runs, list_trash,
    purge_expired_trash, restore_deleted_transaction, undo_import_run, EmptyTrash, ImportRunRead,
    PurgeExpiredTrash, RestoreDeletedTransaction, UndoImportRun,
};

/// A command, as a caller sends it.
///
/// One JSON object per verb, and the object is the same one the Postgres side
/// receives — the update and delete RPCs take their arguments positionally
/// (`(p_id, p, p_user_id)`), so `lib/verb-postgres.mjs` unpacks the same object
/// into that call rather than either side getting a payload of its own.
// The shared postfix is the point: `serde(rename_all = "snake_case")` turns
// these names into the wire's verb strings, so `CreateTransaction` IS
// `"create_transaction"`. Shortening them to please the lint would rename the
// protocol.
#[allow(clippy::enum_variant_names)]
#[derive(Debug, Deserialize)]
#[serde(tag = "verb", content = "payload", rename_all = "snake_case")]
pub enum Command {
    /// [`crate::verbs::create_transaction`].
    CreateTransaction(Box<CreateTransaction>),
    /// [`crate::verbs::update_transaction`].
    UpdateTransaction(Box<UpdateTransaction>),
    /// [`crate::verbs::delete_transaction`]: by hand, so into the Trash.
    DeleteTransaction(Box<DeleteTransaction>),
    // ── The Trash and an import as one thing (20261204090000) ────────────────
    //
    // Each spelled as the cloud function it ports where there is one
    // (`delete_transaction_for_good`, `restore_deleted_transaction`,
    // `purge_expired_trash`, `undo_import_run`), and named for its question
    // where the cloud reads or deletes a table over PostgREST.
    /// [`crate::verbs::delete_transaction_for_good`]: no Trash entry.
    DeleteTransactionForGood(Box<DeleteTransaction>),
    /// [`crate::verbs::restore_deleted_transaction`].
    RestoreDeletedTransaction(Box<RestoreDeletedTransaction>),
    /// [`crate::verbs::empty_trash`].
    EmptyTrash(Box<EmptyTrash>),
    /// [`crate::verbs::purge_expired_trash`].
    PurgeExpiredTrash(Box<PurgeExpiredTrash>),
    /// [`crate::verbs::undo_import_run`].
    UndoImportRun(Box<UndoImportRun>),
    /// [`crate::verbs::list_trash`].
    ListTrash(Box<OwnedRead>),
    /// [`crate::verbs::list_import_runs`].
    ListImportRuns(Box<OwnedRead>),
    /// [`crate::verbs::list_import_run_rows`].
    ListImportRunRows(Box<ImportRunRead>),
    /// [`crate::verbs::list_ledger_history`].
    ListLedgerHistory(Box<LedgerHistoryRead>),
    // Files attached to a transaction (31 Dec 2026). Adding one is not here:
    // the shell does it, because it has to write the file first.
    /// [`crate::verbs::list_attachments`].
    ListAttachments(Box<OwnedRead>),
    /// [`crate::verbs::delete_attachment`].
    DeleteAttachment(Box<DeleteAttachment>),
    // Named for the RPC it ports, not for the older `set_transaction_splits`
    // that is deliberately left alone in the cloud. The two are different write
    // paths with different rules, and a verb string that could mean either is a
    // verb string that will one day mean the wrong one.
    /// [`crate::verbs::set_transaction_splits_with_legs`].
    SetTransactionSplitsWithLegs(Box<SetTransactionSplitsWithLegs>),
    // ── The reconciliation and archive family ────────────────────────────────
    //
    // Five verb strings, each spelled exactly as the RPC it ports — including
    // the two PLURALS, `set_transactions_cleared` and `set_transactions_
    // archived`, whose seam operations are singular (`setTransactionArchived`
    // takes one id and the client sends `[id]`). The narrowing belongs to the
    // port; the verb is the function.
    //
    // Three of the five were restated by 20260810200000_marking_is_not_
    // reconciling.sql and the LIVE definitions are the ones ported: marking now
    // resolves the committed flag, finalize is new, and the archive reads
    // COALESCE(is_reconciled, is_cleared). `unarchive_account` is untouched by
    // that migration and is ported from 20260721130000.
    /// [`crate::verbs::set_transactions_cleared`].
    SetTransactionsCleared(Box<SetTransactionsCleared>),
    /// [`crate::verbs::finalize_reconciliation`].
    FinalizeReconciliation(Box<FinalizeReconciliation>),
    /// [`crate::verbs::set_transactions_archived`].
    SetTransactionsArchived(Box<SetTransactionsArchived>),
    /// [`crate::verbs::archive_transactions_before`].
    ArchiveTransactionsBefore(Box<ArchiveTransactionsBefore>),
    /// [`crate::verbs::unarchive_account`].
    UnarchiveAccount(Box<UnarchiveAccount>),
    // The transfer family. Five RPCs, five verb strings, each spelled exactly as
    // the function it ports — including `clear_transfer_links`, which is what
    // the client's `clearTransferLinks` actually calls (it stopped being a table
    // UPDATE in 20260805145035, and the verb's docs record how that was
    // established rather than assumed).
    /// [`crate::verbs::link_transfer_pair`].
    LinkTransferPair(Box<LinkTransferPair>),
    /// [`crate::verbs::create_transfer_counterpart`].
    CreateTransferCounterpart(Box<CreateTransferCounterpart>),
    /// [`crate::verbs::clear_transfer_links`].
    ClearTransferLinks(Box<ClearTransferLinks>),
    /// [`crate::verbs::repair_claimed_transfer`].
    RepairClaimedTransfer(Box<RepairClaimedTransfer>),
    /// [`crate::verbs::link_split_line_transfer`].
    LinkSplitLineTransfer(Box<LinkSplitLineTransfer>),
    // The family's sixth, and the newest function in the schema
    // (20260810140000). Spelled exactly as the RPC it ports.
    /// [`crate::verbs::repoint_transfer`].
    RepointTransfer(Box<RepointTransfer>),
    // The category family. Three verb strings, each spelled exactly as the
    // function it ports — including the two from 20260808100000, whose LIVE
    // definitions are the ones ported (`apply_category_to_uncategorized` has
    // three definitions across three migrations and only the newest counts).
    /// [`crate::verbs::merge_categories`].
    MergeCategories(Box<MergeCategories>),
    /// [`crate::verbs::merge_category_group`].
    MergeCategoryGroup(Box<MergeCategoryGroup>),
    /// [`crate::verbs::apply_category_to_uncategorized`].
    ApplyCategoryToUncategorized(Box<ApplyCategoryToUncategorized>),
    /// [`crate::verbs::suggest_category_to_uncategorized`] — the fan-out's own
    /// verb since 11 Sep 2026: the same fill-blanks skeleton writing a GUESS
    /// (`category_confirmed = 0`, `needs_review = 1`) instead of a filing.
    SuggestCategoryToUncategorized(Box<SuggestCategoryToUncategorized>),
    /// [`crate::verbs::confirm_transaction_categories`].
    ConfirmTransactionCategories(Box<ConfirmTransactionCategories>),
    // The fourth category verb, and the one whose every protection is a WHERE
    // clause rather than a RAISE. Same name as the RPC it ports; the count it
    // returns is the RPC's, which is not the count SQLite's own single-statement
    // spelling would give (see the verb's module documentation).
    /// [`crate::verbs::delete_unused_categories`].
    DeleteUnusedCategories(Box<DeleteUnusedCategories>),
    // ── The rest of the category family ──────────────────────────────────────
    //
    // Five more verb strings and no function behind any of them: `categories` is
    // written directly over PostgREST too (`planningService.ts:489`, `:568`,
    // `:633`), so what these port is a TypeScript writer (PHASE3-PLAN D-2,
    // argued in full at the head of [`crate::verbs`]).
    //
    // The two creates are two verbs rather than one taking a list, because the
    // SEAM names two operations and the singular's answer is used on the next
    // line as a parent id (B-5). They share one INSERT.
    //
    // `seed_categories` is the odd one and its name says which half of
    // `migrate_categories_atomic` it is: it seeds, and it never remaps (B-4).
    /// [`crate::verbs::create_category`].
    CreateCategory(Box<CreateCategory>),
    /// [`crate::verbs::create_categories`].
    CreateCategories(Box<CreateCategories>),
    /// [`crate::verbs::update_category`].
    UpdateCategory(Box<UpdateCategory>),
    /// [`crate::verbs::delete_category`].
    DeleteCategory(Box<DeleteCategory>),
    /// [`crate::verbs::seed_categories`].
    SeedCategories(Box<SeedCategories>),
    // ── The planning family ──────────────────────────────────────────────────
    //
    // Six more verb strings with no function behind any of them: `budgets` and
    // `goals` are written directly over PostgREST too (`planningService.ts:256`,
    // `:273`, `:289`, `:323`, `:342`, `:379`). PHASE3-PLAN D-2 again.
    //
    // They are the first family in this crate to audit a table the cloud audits
    // NOWHERE — PHASE1-PLAN §2.2, DESIGN.md §5 divergence 10 — and
    // [`crate::verbs::create_budget`] carries that argument in full.
    /// [`crate::verbs::create_budget`].
    CreateBudget(Box<CreateBudget>),
    /// [`crate::verbs::update_budget`].
    UpdateBudget(Box<UpdateBudget>),
    /// [`crate::verbs::delete_budget`].
    DeleteBudget(Box<DeleteBudget>),
    /// [`crate::verbs::create_goal`].
    CreateGoal(Box<CreateGoal>),
    /// [`crate::verbs::update_goal`].
    UpdateGoal(Box<UpdateGoal>),
    /// [`crate::verbs::delete_goal`].
    DeleteGoal(Box<DeleteGoal>),
    // Three more with no function behind them, and a table that had no HOME
    // behind them either until `20260812140000_reports_outlive_the_browser.sql`:
    // the report builder saved its work to `window.localStorage`, so the cloud
    // wrote it nowhere and the desktop edition — whose whole promise is that the
    // FILE is everything — kept it in the WebView's storage instead of the
    // ledger. PHASE3-PLAN D-2 a seventh time.
    //
    // They audit, and NOT by inheriting the planning family's reason: PHASE1-PLAN
    // §2.2 audits budgets and goals because four FIGURES needed a "what changed
    // that?", and a custom report holds no figure at all. What it holds is work
    // the person authored, in the file's only copy of it, and the question the
    // entries answer is "where did my report go?".
    // [`crate::verbs::create_custom_report`] argues it.
    /// [`crate::verbs::create_custom_report`].
    CreateCustomReport(Box<CreateCustomReport>),
    /// [`crate::verbs::update_custom_report`].
    UpdateCustomReport(Box<UpdateCustomReport>),
    /// [`crate::verbs::delete_custom_report`].
    DeleteCustomReport(Box<DeleteCustomReport>),
    // ── The investment family ────────────────────────────────────────────────
    //
    // Four more verb strings with no function behind any of them: `investments`
    // is written straight over PostgREST too (`investmentService.ts:231`,
    // `:287`, `:305`, `:336`). PHASE3-PLAN D-2, a sixth time.
    //
    // The last region of the data layer to reach the seam at all: until this
    // slice the app's Investments page called `InvestmentService` DIRECTLY, so
    // holdings had no port, no second engine and no differential coverage —
    // which is what kept that page out of the desktop router with the chain
    // written out in `src/desktop/routes.ts`.
    //
    // They audit, inheriting the planning family's divergence 10 rather than the
    // dismissals' exemption. [`crate::verbs::create_investment`] says why.
    /// [`crate::verbs::create_investment`].
    CreateInvestment(Box<CreateInvestment>),
    /// [`crate::verbs::update_investment`].
    UpdateInvestment(Box<UpdateInvestment>),
    /// [`crate::verbs::delete_investment`].
    DeleteInvestment(Box<DeleteInvestment>),
    /// [`crate::verbs::apply_investment_prices`].
    ApplyInvestmentPrices(Box<ApplyInvestmentPrices>),
    /// [`crate::verbs::record_investment_event`] — one trade.
    RecordInvestmentEvent(Box<RecordInvestmentEvent>),
    /// [`crate::verbs::import_investment_events`] — another program's trades.
    ImportInvestmentEvents(Box<ImportInvestmentEvents>),
    /// [`crate::verbs::move_investment_event_date`] — a trade to another day, its price with it.
    MoveInvestmentEventDate(Box<MoveInvestmentEventDate>),
    /// [`crate::verbs::delete_investment_event`] — one trade.
    DeleteInvestmentEvent(Box<DeleteInvestmentEvent>),
    /// [`crate::verbs::delete_investment_events`] — a deleted holding's trades.
    DeleteInvestmentEvents(Box<DeleteInvestmentEvents>),
    /// [`crate::verbs::record_investment_price`] — a typed price.
    RecordInvestmentPrice(Box<RecordInvestmentPrice>),
    /// [`crate::verbs::import_investment_prices`] — prices that only fill a gap.
    ImportInvestmentPrices(Box<ImportInvestmentPrices>),
    // ── The dismissal pair ───────────────────────────────────────────────────
    //
    // Two more verb strings with no function behind either: `suggestion_
    // dismissals` is written directly over PostgREST too
    // (`suggestionDismissalService.ts:98-100`, `:126-131`). PHASE3-PLAN D-2 a
    // fourth time.
    //
    // The first family here that does NOT audit, and it is a decision rather
    // than a gap: `20260806180000:75-79` argues it on the merits — the trail
    // answers "what happened to this money", and a dismissal holds no figure in
    // either engine. [`crate::verbs::dismiss_suggestion`] carries it in full.
    /// [`crate::verbs::dismiss_suggestion`].
    DismissSuggestion(Box<DismissSuggestion>),
    /// [`crate::verbs::set_forecast_adjustment`] — state one category's
    /// scenario figure. The dismissal family's company: a judgment, unaudited.
    SetForecastAdjustment(Box<SetForecastAdjustment>),
    /// [`crate::verbs::clear_forecast_adjustment`] — back to the base.
    ClearForecastAdjustment(Box<ClearForecastAdjustment>),
    // What is expected, as stored (owner, 2 Dec 2026). Plain table writes in
    // the cloud too (`expectedPlansService.ts`); the dismissals' company, so
    // unaudited. [`crate::verbs::create_expected_item`] carries the argument.
    /// [`crate::verbs::create_expected_item`] — an item made by hand.
    CreateExpectedItem(Box<CreateExpectedItem>),
    /// [`crate::verbs::update_expected_item`].
    UpdateExpectedItem(Box<UpdateExpectedItem>),
    /// [`crate::verbs::delete_expected_item`] — the item and its says.
    DeleteExpectedItem(Box<DeleteExpectedRow>),
    /// [`crate::verbs::set_expected_say`] — the owner's word about one occurrence.
    SetExpectedSay(Box<SetExpectedSay>),
    /// [`crate::verbs::clear_expected_say`].
    ClearExpectedSay(Box<DeleteExpectedRow>),
    /// [`crate::verbs::restore_suggestion`].
    RestoreSuggestion(Box<RestoreSuggestion>),
    // The restore family. Four verb strings, each spelled exactly as the
    // function it ports — including `restore_user_chunk`, whose LOCAL payload
    // carries a LIST of chunks because the whole restore is one transaction here
    // (DESIGN.md §5 divergence 6). The name is kept singular because a verb
    // string that differs from the function it ports is a verb string that will
    // one day be mapped to the wrong function.
    /// [`crate::verbs::user_financial_data_is_empty`].
    UserFinancialDataIsEmpty(Box<UserFinancialDataIsEmpty>),
    /// [`crate::verbs::wipe_user_financial_data`].
    WipeUserFinancialData(Box<WipeUserFinancialData>),
    /// [`crate::verbs::restore_user_chunk`].
    RestoreUserChunk(Box<RestoreUserChunk>),
    /// [`crate::verbs::finalize_user_restore`].
    FinalizeUserRestore(Box<FinalizeUserRestore>),
    // The backup pair, and the two verb strings in this enum that name no
    // Postgres function at all: the cloud collects over PostgREST from
    // TypeScript, and restores by calling the two above ~34 times. See
    // [`crate::verbs::collect_backup`] for what is ported and what deliberately
    // stays in the one TypeScript builder all three engines share.
    /// [`crate::verbs::collect_backup`].
    CollectBackup(Box<CollectBackup>),
    /// [`crate::verbs::restore_backup`].
    RestoreBackup(Box<RestoreBackup>),
    // ── The preferences pair ─────────────────────────────────────────────────
    //
    // Two more verb strings with no function behind either: `user_preferences`
    // is written directly over PostgREST too (`preferencesService.ts:259-279`).
    // PHASE3-PLAN D-2 a fifth time.
    //
    // They sit beside the backup pair rather than beside the reads because that
    // is the shape they have — one whole document in, one whole document out —
    // and because a backup FILE carries the same document as its own top-level
    // section. `collect_backup` reads fifteen TABLES; this reads the sixteenth
    // thing a file holds, which is not a table's worth of rows but one row's
    // worth of somebody's choices.
    /// [`crate::verbs::read_preferences`].
    ReadPreferences(Box<ReadPreferences>),
    /// [`crate::verbs::write_preferences`].
    WritePreferences(Box<WritePreferences>),
    // The account snap: service-role only in the cloud, and the one function in
    // the schema that assigns an absolute balance without breaking B-1.
    /// [`crate::verbs::link_bank_account_snap`].
    LinkBankAccountSnap(Box<LinkBankAccountSnap>),
    // ── The account family ───────────────────────────────────────────────────
    //
    // Three verbs and no function between them: the cloud writes `accounts`
    // directly over PostgREST, so what these port is a TypeScript writer
    // (PHASE3-PLAN D-2, argued in full at the head of [`crate::verbs`]).
    //
    // The names are the SEAM's, not the service's, and one of them differs on
    // purpose: `accountService.deleteAccount` sets `is_active = false` and
    // deletes nothing, and `dataPort.ts` had already renamed it `closeAccount`
    // for that reason. A verb string that says `delete` for a soft close is a
    // verb string somebody will one day implement as a delete.
    //
    // There is deliberately no `reopen_account`: reopening is
    // `update_account` with `is_active: true`, which is what the cloud does too.
    /// [`crate::verbs::create_account`].
    CreateAccount(Box<CreateAccount>),
    /// [`crate::verbs::update_account`].
    UpdateAccount(Box<UpdateAccount>),
    /// [`crate::verbs::close_account`].
    CloseAccount(Box<CloseAccount>),
    // The ingest surface. Two verb strings, each spelled as the function it
    // ports minus the `_atomic` every verb in this crate drops.
    //
    // PHASE1-PLAN §3.2 also lists an `import_transactions`, and it is NOT this
    // one: that is the admission-control verb over `RawRow`, which decides what
    // a file's text MEANS before anything is stored. This is the write path such
    // a verb would end in — the port of the RPC that exists today. Named here
    // rather than left to be discovered, because two things called
    // `import_transactions` is exactly how the wrong one gets called.
    /// [`crate::verbs::import_transactions`].
    ImportTransactions(Box<ImportTransactions>),
    /// [`crate::verbs::import_bank_transactions`].
    ImportBankTransactions(Box<ImportBankTransactions>),
    // ── The reads ────────────────────────────────────────────────────────────
    //
    // Eleven verbs that answer and write nothing, and then a twelfth below them
    // that is seven of theirs at once. Ten are named for the question
    // they answer rather than for a function they port, because there is no
    // function to port: the cloud reads those tables over PostgREST, so what is
    // ported is a QUERY — its filter and its ORDER BY, spelled out in
    // [`crate::verbs::reads`] alongside the plan each one was measured to use.
    //
    // `list_custom_reports` is the newest and the one whose ORDER BY is NOT the
    // cloud's: its page lists reports by `updated_at DESC`, and a key that moves
    // under the reader reshuffles a drawn list. Declared, and argued at the
    // read.
    //
    // `list_closed_accounts` is a second verb rather than a flag on the first,
    // and that is the naming discipline rather than an accident: two questions
    // get two names, and a payload with `{"open": false}` in it is a payload
    // that will one day be sent by mistake.
    //
    // Ten of the eleven share ONE payload type — an owner, and nothing else. The
    // dispatch stays exhaustive over VARIANTS, so a twelfth read still has to
    // be armed below or the crate does not compile.
    /// [`crate::verbs::list_accounts`].
    ListAccounts(Box<OwnedRead>),
    /// [`crate::verbs::list_closed_accounts`].
    ListClosedAccounts(Box<OwnedRead>),
    /// [`crate::verbs::list_categories`].
    ListCategories(Box<OwnedRead>),
    /// [`crate::verbs::list_budgets`].
    ListBudgets(Box<OwnedRead>),
    /// [`crate::verbs::list_goals`].
    ListGoals(Box<OwnedRead>),
    /// [`crate::verbs::list_custom_reports`].
    ListCustomReports(Box<OwnedRead>),
    /// [`crate::verbs::list_investments`].
    ListInvestments(Box<OwnedRead>),
    /// [`crate::verbs::list_investment_events`].
    ListInvestmentEvents(Box<ListInvestmentEvents>),
    /// [`crate::verbs::list_investment_prices`].
    ListInvestmentPrices(Box<ListInvestmentPrices>),
    /// [`crate::verbs::list_suggestion_dismissals`].
    ListSuggestionDismissals(Box<OwnedRead>),
    /// [`crate::verbs::list_forecast_adjustments`].
    ListForecastAdjustments(Box<OwnedRead>),
    /// [`crate::verbs::list_expected_items`].
    ListExpectedItems(Box<OwnedRead>),
    /// [`crate::verbs::list_expected_says`].
    ListExpectedSays(Box<OwnedRead>),
    // The heavy four. They differ from the six above in what they run over —
    // one person's whole history rather than a page of settings — which is why
    // their plans are measured at 50k rows in [`crate::verbs::reads`] rather
    // than argued from the size of a list of accounts.
    //
    // `account_balances` is the only read here that IS a port of a function
    // (`20260722160000`), and the only verb in the crate that answers with money
    // it computed rather than money it stored. Its four properties are in
    // [`crate::row::balance`].
    //
    // `splits_for` is the one read with a payload of its own, because it names a
    // PARENT. The seam spells the distinction with a suffix —
    // `listTransactionSplits` against `listTransactionSplitsFor` — and the verb
    // strings keep it.
    /// [`crate::verbs::list_transactions`].
    ListTransactions(Box<OwnedRead>),
    /// [`crate::verbs::list_transaction_splits`].
    ListTransactionSplits(Box<OwnedRead>),
    /// [`crate::verbs::splits_for`].
    SplitsFor(Box<SplitsFor>),
    /// [`crate::verbs::account_balances`].
    AccountBalances(Box<OwnedRead>),
    // The composite, and the twelfth thing that answers without writing. It
    // takes the same owner-only payload the reads take, because it is the same
    // question asked seven times at once — and NOT a payload of its own with
    // `include_balances` or `since` in it, which is what a composite grows if
    // its payload is a place things can be added to.
    //
    // The name is the seam's method, `loadBoot`, in this crate's spelling. It is
    // a port of no SQL: the thing it ports is `DataServiceImpl.loadBoot`, whose
    // body IS seven of the reads above.
    /// [`crate::verbs::load_boot`].
    LoadBoot(Box<OwnedRead>),
    // The only verb here that is NOT a port: the cloud has no verify_integrity,
    // no view and no equivalent, and the verb's module documentation carries the
    // trace that establishes it. Its payload is `{}` — it takes not even an
    // owner, because integrity is a property of the file.
    /// [`crate::verbs::verify_integrity`].
    VerifyIntegrity(Box<VerifyIntegrity>),
    // ── The admission surface ────────────────────────────────────────────────
    //
    // Seven commands that decide what a parsed row MEANS, and write nothing.
    // They are dispatched by `plan` below, BEFORE the database is opened, and
    // handing one a database is a fault: see that function for why the refusal
    // is worth more than the convenience.
    //
    // None of these is a port of a Postgres function — there is none to port.
    // Their oracle is the TypeScript module each one names, executed side by
    // side with this crate by `scripts/local-sqlite/admission.mjs`.
    /// [`crate::admission::plan_statement_duplicates`].
    PlanStatementDuplicates(Box<PlanStatementDuplicates>),
    /// [`crate::admission::plan_statement_bank_balance`].
    PlanStatementBankBalance(Box<PlanStatementBankBalance>),
    /// [`crate::admission::plan_feed_overlap`].
    PlanFeedOverlap(Box<PlanFeedOverlap>),
    /// [`crate::admission::plan_cleared_flag`].
    PlanClearedFlag(Box<PlanClearedFlag>),
    /// [`crate::admission::plan_account_identifiers`].
    PlanAccountIdentifiers(Box<PlanAccountIdentifiers>),
    /// [`crate::admission::plan_account_identifier_match`].
    PlanAccountIdentifierMatch(Box<PlanAccountIdentifierMatch>),
    /// [`crate::admission::plan_category_admission`].
    PlanCategoryAdmission(Box<PlanCategoryAdmission>),
}

/// Read one command out of its JSON text.
///
/// # Errors
/// The refusal to send back, ready-made: a malformed command is a REFUSAL, not
/// a fault. The caller asked for something and is being told no, in the same
/// envelope every other no arrives in — and it is told before a file is opened,
/// which is what makes "an unknown verb never reaches a connection" a fact
/// about the code rather than a claim about it.
pub fn parse(input: &str) -> Result<Command, Response> {
    serde_json::from_str(input).map_err(|error| {
        let message = error.to_string();
        Response::Error {
            ok: false,
            error: ErrorBody {
                code: boundary_code(&message),
                message,
                hint: None,
            },
        }
    })
}

/// Recover the machine code from a serde error message.
///
/// A `Deserialize` implementation can only fail with prose, so `Money`'s
/// refusals arrive here as text with their code embedded. Without this, a
/// sub-penny amount — a named, decided, tested refusal — would be reported as
/// a generic `invalid_command`, and a spec could not tell it from a typo.
///
/// `unknown_field` is here for the same reason and is the local edition's
/// DECLARED divergence from `update_transaction_atomic`, which discards a key it
/// does not know. A divergence that reports as `invalid_command` is
/// indistinguishable from a malformed request, and the whole point of it is that
/// the caller can tell the difference.
fn boundary_code(message: &str) -> String {
    if let Some(code) = crate::money::BOUNDARY_CODES
        .iter()
        .find(|code| message.contains(*code))
    {
        return (*code).to_owned();
    }
    // The same recovery for the OTHER fixed-point boundary. A quantity sent as
    // a JSON number, or a unit price with nine decimal places, is a named and
    // decided refusal (divergence M-2) and would otherwise be reported as a
    // generic `invalid_command` — indistinguishable from a typo, which is the
    // exact failure this function exists to prevent for money.
    if let Some(code) = crate::scaled::SCALED_BOUNDARY_CODES
        .iter()
        .find(|code| message.contains(*code))
    {
        return (*code).to_owned();
    }
    // And for an account's interest rate, the third fixed-point boundary: a
    // fifth decimal place or a rate above 100 is a decided refusal with a name.
    if let Some(code) = crate::rate::RATE_BOUNDARY_CODES
        .iter()
        .find(|code| message.contains(*code))
    {
        return (*code).to_owned();
    }
    // serde's own wording for `deny_unknown_fields`. Matched on the prefix
    // rather than reconstructed, because the rest of the message names the key
    // and lists the ones that were expected, and that is the useful half.
    if message.starts_with("unknown field") {
        return "unknown_field".to_owned();
    }
    "invalid_command".to_owned()
}

/// The admission commands, answered without a database.
///
/// # Errors
/// `Err(command)` hands a write verb back untouched, so the write dispatch
/// below stays exhaustive: a verb added to [`Command`] and forgotten here falls
/// through to that match and fails to compile, which is the failure everybody
/// wants and nobody gets from a catch-all on both sides.
///
/// The `Ok` is itself a result, because a planner can refuse.
pub fn plan(command: Command) -> Result<Result<serde_json::Value, CoreError>, Command> {
    match command {
        Command::PlanStatementDuplicates(payload) => {
            Ok(as_json(plan_statement_duplicates(&payload)))
        }
        Command::PlanStatementBankBalance(payload) => {
            Ok(as_json(plan_statement_bank_balance(&payload)))
        }
        Command::PlanFeedOverlap(payload) => Ok(as_json(plan_feed_overlap(&payload))),
        Command::PlanClearedFlag(payload) => Ok(as_json(plan_cleared_flag(&payload))),
        Command::PlanAccountIdentifiers(payload) => Ok(as_json(plan_account_identifiers(&payload))),
        Command::PlanAccountIdentifierMatch(payload) => {
            Ok(as_json(plan_account_identifier_match(&payload)))
        }
        Command::PlanCategoryAdmission(payload) => Ok(as_json(plan_category_admission(&payload))),
        other => Err(other),
    }
}

/// Run one write verb against an open ledger.
///
/// THE match, and the one place a verb string becomes a call. Spelling every
/// variant out rather than writing `_` is what makes the compiler refuse a NEW
/// verb that nobody dispatched; see this module's documentation for why that
/// property only holds while there is exactly one of these.
///
/// # Errors
/// [`CoreError`] as the verb returns it: a [`CoreError::Refused`] is the ledger
/// declining and the file is intact, a [`CoreError::Storage`] is a fault.
// It passed a hundred lines when the category family landed, and the lint's
// remedy — break it up — is the one change this function may never take. Every
// arm is two lines and there is no logic between them to extract; splitting the
// match into `dispatch_writes` and `dispatch_reads` would give two exhaustive
// matches over two halves of one enum, and NEITHER would notice a variant the
// other forgot. That is R-10, and it is the whole reason this file exists rather
// than forty Tauri commands.
#[allow(clippy::too_many_lines)]
pub fn dispatch(
    connection: &mut rusqlite::Connection,
    command: Command,
) -> Result<serde_json::Value, CoreError> {
    match command {
        Command::CreateTransaction(payload) => {
            create_transaction(connection, *payload).and_then(as_json)
        }
        Command::UpdateTransaction(payload) => {
            update_transaction(connection, *payload).and_then(as_json)
        }
        Command::DeleteTransaction(payload) => {
            delete_transaction(connection, *payload).and_then(as_json)
        }
        Command::DeleteTransactionForGood(payload) => {
            delete_transaction_for_good(connection, *payload).and_then(as_json)
        }
        Command::RestoreDeletedTransaction(payload) => {
            restore_deleted_transaction(connection, *payload).and_then(as_json)
        }
        Command::EmptyTrash(payload) => empty_trash(connection, *payload).and_then(as_json),
        Command::PurgeExpiredTrash(payload) => {
            purge_expired_trash(connection, *payload).and_then(as_json)
        }
        Command::UndoImportRun(payload) => undo_import_run(connection, *payload).and_then(as_json),
        // Three reads: `&*connection`, so the desktop shell may admit them to
        // its read list (apps/desktop/src-tauri/src/main.rs, READ_VERBS).
        Command::ListTrash(payload) => list_trash(&*connection, *payload).and_then(as_json),
        Command::ListImportRuns(payload) => {
            list_import_runs(&*connection, *payload).and_then(as_json)
        }
        Command::ListImportRunRows(payload) => {
            list_import_run_rows(&*connection, *payload).and_then(as_json)
        }
        // A read, by the same rule.
        Command::ListAttachments(payload) => list_attachments(&*connection, *payload).and_then(as_json),
        Command::DeleteAttachment(payload) => delete_attachment(connection, *payload).and_then(as_json),
        Command::ListLedgerHistory(payload) => {
            list_ledger_history(&*connection, *payload).and_then(as_json)
        }
        Command::SetTransactionSplitsWithLegs(payload) => {
            set_transaction_splits_with_legs(connection, *payload).and_then(as_json)
        }
        Command::LinkTransferPair(payload) => {
            link_transfer_pair(connection, *payload).and_then(as_json)
        }
        Command::CreateTransferCounterpart(payload) => {
            create_transfer_counterpart(connection, *payload).and_then(as_json)
        }
        Command::ClearTransferLinks(payload) => {
            clear_transfer_links(connection, *payload).and_then(as_json)
        }
        Command::RepairClaimedTransfer(payload) => {
            repair_claimed_transfer(connection, *payload).and_then(as_json)
        }
        Command::RepointTransfer(payload) => {
            repoint_transfer(connection, *payload).and_then(as_json)
        }
        Command::LinkSplitLineTransfer(payload) => {
            link_split_line_transfer(connection, *payload).and_then(as_json)
        }
        Command::SetTransactionsCleared(payload) => {
            set_transactions_cleared(connection, *payload).and_then(as_json)
        }
        Command::FinalizeReconciliation(payload) => {
            finalize_reconciliation(connection, *payload).and_then(as_json)
        }
        Command::SetTransactionsArchived(payload) => {
            set_transactions_archived(connection, *payload).and_then(as_json)
        }
        Command::ArchiveTransactionsBefore(payload) => {
            archive_transactions_before(connection, *payload).and_then(as_json)
        }
        Command::UnarchiveAccount(payload) => {
            unarchive_account(connection, *payload).and_then(as_json)
        }
        Command::MergeCategories(payload) => {
            merge_categories(connection, *payload).and_then(as_json)
        }
        Command::MergeCategoryGroup(payload) => {
            merge_category_group(connection, *payload).and_then(as_json)
        }
        Command::ApplyCategoryToUncategorized(payload) => {
            apply_category_to_uncategorized(connection, *payload).and_then(as_json)
        }
        Command::SuggestCategoryToUncategorized(payload) => {
            suggest_category_to_uncategorized(connection, *payload).and_then(as_json)
        }
        Command::ConfirmTransactionCategories(payload) => {
            confirm_transaction_categories(connection, *payload).and_then(as_json)
        }
        Command::DeleteUnusedCategories(payload) => {
            delete_unused_categories(connection, *payload).and_then(as_json)
        }
        Command::CreateCategory(payload) => create_category(connection, *payload).and_then(as_json),
        Command::CreateCategories(payload) => {
            create_categories(connection, *payload).and_then(as_json)
        }
        Command::UpdateCategory(payload) => update_category(connection, *payload).and_then(as_json),
        Command::DeleteCategory(payload) => delete_category(connection, *payload).and_then(as_json),
        Command::SeedCategories(payload) => seed_categories(connection, *payload).and_then(as_json),
        Command::CreateBudget(payload) => create_budget(connection, *payload).and_then(as_json),
        Command::UpdateBudget(payload) => update_budget(connection, *payload).and_then(as_json),
        Command::DeleteBudget(payload) => delete_budget(connection, *payload).and_then(as_json),
        Command::CreateGoal(payload) => create_goal(connection, *payload).and_then(as_json),
        Command::UpdateGoal(payload) => update_goal(connection, *payload).and_then(as_json),
        Command::DeleteGoal(payload) => delete_goal(connection, *payload).and_then(as_json),
        Command::CreateCustomReport(payload) => {
            create_custom_report(connection, *payload).and_then(as_json)
        }
        Command::UpdateCustomReport(payload) => {
            update_custom_report(connection, *payload).and_then(as_json)
        }
        Command::DeleteCustomReport(payload) => {
            delete_custom_report(connection, *payload).and_then(as_json)
        }
        Command::CreateInvestment(payload) => {
            create_investment(connection, *payload).and_then(as_json)
        }
        Command::UpdateInvestment(payload) => {
            update_investment(connection, *payload).and_then(as_json)
        }
        Command::DeleteInvestment(payload) => {
            delete_investment(connection, *payload).and_then(as_json)
        }
        Command::ApplyInvestmentPrices(payload) => {
            apply_investment_prices(connection, *payload).and_then(as_json)
        }
        Command::RecordInvestmentEvent(payload) => {
            record_investment_event(connection, *payload).and_then(as_json)
        }
        Command::ImportInvestmentEvents(payload) => {
            import_investment_events(connection, *payload).and_then(as_json)
        }
        Command::MoveInvestmentEventDate(payload) => {
            move_investment_event_date(connection, *payload).and_then(as_json)
        }
        Command::DeleteInvestmentEvent(payload) => {
            delete_investment_event(connection, *payload).and_then(as_json)
        }
        Command::DeleteInvestmentEvents(payload) => {
            delete_investment_events(connection, *payload).and_then(as_json)
        }
        Command::RecordInvestmentPrice(payload) => {
            record_investment_price(connection, *payload).and_then(as_json)
        }
        Command::ImportInvestmentPrices(payload) => {
            import_investment_prices(connection, *payload).and_then(as_json)
        }
        Command::DismissSuggestion(payload) => {
            dismiss_suggestion(connection, *payload).and_then(as_json)
        }
        Command::SetForecastAdjustment(payload) => {
            set_forecast_adjustment(connection, *payload).and_then(as_json)
        }
        Command::ClearForecastAdjustment(payload) => {
            clear_forecast_adjustment(connection, *payload).and_then(as_json)
        }
        Command::CreateExpectedItem(payload) => {
            create_expected_item(connection, *payload).and_then(as_json)
        }
        Command::UpdateExpectedItem(payload) => {
            update_expected_item(connection, *payload).and_then(as_json)
        }
        Command::DeleteExpectedItem(payload) => {
            delete_expected_item(connection, *payload).and_then(as_json)
        }
        Command::SetExpectedSay(payload) => {
            set_expected_say(connection, *payload).and_then(as_json)
        }
        Command::ClearExpectedSay(payload) => {
            clear_expected_say(connection, *payload).and_then(as_json)
        }
        Command::RestoreSuggestion(payload) => {
            restore_suggestion(connection, *payload).and_then(as_json)
        }
        // The only verb that needs no `&mut`: it opens no transaction, because
        // it writes nothing.
        Command::UserFinancialDataIsEmpty(payload) => {
            user_financial_data_is_empty(&*connection, *payload).and_then(as_json)
        }
        Command::WipeUserFinancialData(payload) => {
            wipe_user_financial_data(connection, *payload).and_then(as_json)
        }
        Command::RestoreUserChunk(payload) => {
            restore_user_chunk(connection, *payload).and_then(as_json)
        }
        Command::FinalizeUserRestore(payload) => {
            finalize_user_restore(connection, *payload).and_then(as_json)
        }
        Command::CollectBackup(payload) => collect_backup(connection, *payload).and_then(as_json),
        Command::RestoreBackup(payload) => restore_backup(connection, *payload).and_then(as_json),
        // The third verb that needs no `&mut`, and for the same reason as the
        // first two: it writes nothing.
        Command::ReadPreferences(payload) => {
            read_preferences(&*connection, *payload).and_then(as_json)
        }
        Command::WritePreferences(payload) => {
            write_preferences(connection, *payload).and_then(as_json)
        }
        Command::LinkBankAccountSnap(payload) => {
            link_bank_account_snap(connection, *payload).and_then(as_json)
        }
        Command::CreateAccount(payload) => create_account(connection, *payload).and_then(as_json),
        Command::UpdateAccount(payload) => update_account(connection, *payload).and_then(as_json),
        Command::CloseAccount(payload) => close_account(connection, *payload).and_then(as_json),
        Command::ImportTransactions(payload) => {
            import_transactions(connection, *payload).and_then(as_json)
        }
        Command::ImportBankTransactions(payload) => {
            import_bank_transactions(connection, *payload).and_then(as_json)
        }
        // The second verb that needs no `&mut`, and for the same reason as the
        // first: it writes nothing.
        Command::VerifyIntegrity(payload) => {
            verify_integrity(&*connection, *payload).and_then(as_json)
        }
        // The reads, and every one of them takes `&*connection` for the same
        // reason those two do: a read opens no transaction. Ten arms rather
        // than one `Command::List…(_) => list(…)` helper, because the enum's
        // whole property is that each variant is spelled once here — an arm
        // that dispatched several verbs through one function would be a place
        // for two of them to become the same answer without the compiler
        // noticing.
        Command::ListAccounts(payload) => list_accounts(&*connection, *payload).and_then(as_json),
        Command::ListClosedAccounts(payload) => {
            list_closed_accounts(&*connection, *payload).and_then(as_json)
        }
        Command::ListCategories(payload) => {
            list_categories(&*connection, *payload).and_then(as_json)
        }
        Command::ListBudgets(payload) => list_budgets(&*connection, *payload).and_then(as_json),
        Command::ListGoals(payload) => list_goals(&*connection, *payload).and_then(as_json),
        // Answers with the whole report — components and filters as stored —
        // because the only thing anybody does with a report is generate it, and
        // a generator handed half a definition draws half a report in silence.
        Command::ListCustomReports(payload) => {
            list_custom_reports(&*connection, *payload).and_then(as_json)
        }
        Command::ListInvestments(payload) => {
            list_investments(&*connection, *payload).and_then(as_json)
        }
        Command::ListInvestmentEvents(payload) => {
            list_investment_events(&*connection, *payload).and_then(as_json)
        }
        Command::ListInvestmentPrices(payload) => {
            list_investment_prices(&*connection, *payload).and_then(as_json)
        }
        Command::ListSuggestionDismissals(payload) => {
            list_suggestion_dismissals(&*connection, *payload).and_then(as_json)
        }
        Command::ListForecastAdjustments(payload) => {
            list_forecast_adjustments(&*connection, *payload).and_then(as_json)
        }
        Command::ListExpectedItems(payload) => {
            list_expected_items(&*connection, *payload).and_then(as_json)
        }
        Command::ListExpectedSays(payload) => {
            list_expected_says(&*connection, *payload).and_then(as_json)
        }
        Command::ListTransactions(payload) => {
            list_transactions(&*connection, *payload).and_then(as_json)
        }
        Command::ListTransactionSplits(payload) => {
            list_transaction_splits(&*connection, *payload).and_then(as_json)
        }
        Command::SplitsFor(payload) => splits_for(&*connection, *payload).and_then(as_json),
        Command::AccountBalances(payload) => {
            account_balances(&*connection, *payload).and_then(as_json)
        }
        // The one answering verb that takes the connection by `&mut`, and the
        // only place in this match where that is not a sign of a write: it
        // opens a DEFERRED read transaction so its six answers are one
        // snapshot, and a transaction needs the connection to itself.
        Command::LoadBoot(payload) => load_boot(connection, *payload).and_then(as_json),
        // A self-check with a name, and the same shape as the split writer's
        // `split_write_inconsistent`: [`plan`] above answers every one of these
        // and returns before a file is ever opened, so nothing can arrive here.
        // Spelling the seven names out rather than writing `_` is what makes
        // the compiler refuse a NEW verb that nobody dispatched — and if a plan
        // verb is ever added to this arm and forgotten in [`plan`], the caller
        // is told so by name instead of being handed a connection.
        Command::PlanStatementDuplicates(_)
        | Command::PlanStatementBankBalance(_)
        | Command::PlanFeedOverlap(_)
        | Command::PlanClearedFlag(_)
        | Command::PlanAccountIdentifiers(_)
        | Command::PlanAccountIdentifierMatch(_)
        | Command::PlanCategoryAdmission(_) => Err(CoreError::InvalidCommand(
            "plan_dispatch_missed: an admission command reached the write dispatch".to_owned(),
        )),
    }
}

/// One verb's outcome, as the wire's response.
///
/// # Errors
/// A storage fault is `Err`: the caller must be able to tell "the verb refused"
/// from "the harness is broken", and the two leave by different doors.
pub fn respond(outcome: Result<serde_json::Value, CoreError>) -> Result<Response, String> {
    Ok(match outcome {
        Ok(result) => Response::Ok { ok: true, result },
        Err(CoreError::Storage(error)) => return Err(format!("storage fault: {error}")),
        Err(CoreError::Refused(refusal)) => Response::Error {
            ok: false,
            error: ErrorBody {
                code: refusal.code().to_owned(),
                message: refusal.message().to_owned(),
                hint: refusal.hint().map(ToOwned::to_owned),
            },
        },
        Err(error @ CoreError::InvalidCommand(_)) => Response::Error {
            ok: false,
            error: ErrorBody {
                code: error.code().to_owned(),
                message: error.to_string(),
                hint: None,
            },
        },
    })
}

/// The envelope. `ok` is a field rather than a tag because it is read by
/// callers that never learn Rust exists.
#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum Response {
    /// The verb answered. `ok` is always `true`.
    Ok {
        /// Always `true`.
        ok: bool,
        /// What the verb returned, serialised.
        result: serde_json::Value,
    },
    /// The verb, or the parse before it, said no. `ok` is always `false`.
    Error {
        /// Always `false`.
        ok: bool,
        /// The refusal.
        error: ErrorBody,
    },
}

/// A refusal on the wire: a name to match on, a sentence to show, and
/// sometimes a second sentence saying what to do about it.
#[derive(Debug, Serialize)]
pub struct ErrorBody {
    code: String,
    message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    hint: Option<String>,
}

/// Every verb's result serialises the same way, and every one of them carries a
/// `transaction` key the harness reads. One function so a fourth verb cannot
/// invent a third shape.
fn as_json<T: Serialize>(result: T) -> Result<serde_json::Value, CoreError> {
    serde_json::to_value(&result)
        .map_err(|error| CoreError::InvalidCommand(format!("result: {error}")))
}
