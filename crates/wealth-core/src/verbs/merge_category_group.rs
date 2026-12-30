//! `merge_category_group` (20261229180000): one category group joined to another.
//!
//! Merged from a PLAN the person has looked at: every category inside the group
//! is named once, either with the one it joins or as moving across, together
//! with the budgets they chose not to keep. A plan that no
//! longer matches the file refuses the whole merge, because nobody was asked
//! about what has changed since.
//!
//! Each join is an ordinary leaf merge with all of its refusals
//! (`merge_categories::merge_within`), and what was filed on the group itself
//! follows through the same `absorb`. One SQLite transaction, or none of it.

use std::collections::BTreeSet;

use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};

use crate::audit::{self, Action};
use crate::db;
use crate::error::{CoreError, CoreResult, Refusal};
use crate::row::budget;
use crate::row::category::{self, CategoryRow};

use super::merge_categories::{absorb, merge_within, Counts};

/// The command. `(p_source_id, p_target_id, p_plan, p_user_id)` as one object.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MergeCategoryGroup {
    /// The group being merged away.
    #[serde(default)]
    pub source_id: Option<String>,
    /// The group it joins.
    #[serde(default)]
    pub target_id: Option<String>,
    /// What the person decided.
    #[serde(default)]
    pub plan: GroupPlan,
    /// Whose. Absent names no owner.
    #[serde(default)]
    pub user_id: Option<String>,
}

/// What the person decided about everything inside the group.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GroupPlan {
    /// Every category inside the group, once.
    #[serde(default)]
    pub children: Vec<PlannedChild>,
    /// Budgets not kept.
    #[serde(default)]
    pub drop_budget_ids: Vec<String>,
}

/// One category inside the group.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PlannedChild {
    /// Which one.
    pub id: String,
    /// The one it joins in the other group. Absent: it moves across as it is.
    #[serde(default)]
    pub join_id: Option<String>,
}

/// What the verb hands back.
#[derive(Debug, Serialize)]
pub struct MergeCategoryGroupResult {
    /// The RPC's counts, under the RPC's names.
    pub answer: GroupMergeAnswer,
    /// The last audit entry: the group's own removal.
    pub audit_seq: i64,
    /// Its chained hash.
    pub audit_row_hash: String,
}

/// What moved, joined and went.
#[derive(Debug, Serialize)]
pub struct GroupMergeAnswer {
    /// The group that is gone.
    pub source_id: String,
    /// The group everything is in now.
    pub target_id: String,
    /// Categories joined to one already there.
    pub categories_joined: i64,
    /// Categories moved across as they were.
    pub categories_moved: i64,
    /// Budgets the person chose not to keep.
    pub budgets_dropped: i64,
    /// Whole transactions re-filed.
    pub transactions: i64,
    /// Split lines re-filed.
    pub split_lines: i64,
    /// Split parents touched, counted once for each merge that touched them.
    pub split_transactions: i64,
    /// Budgets re-pointed.
    pub budgets: i64,
    /// Recurring templates re-pointed.
    pub recurring: i64,
    /// Hand-made expected items re-filed.
    pub expected_items: i64,
    /// Forecast figures moved.
    pub forecast_adjustments: i64,
}

/// Join one category group to another, or change nothing.
///
/// # Errors
/// [`CoreError::Refused`] for the refusals of 20261229180000, or any refusal of
/// a merge in the plan; [`CoreError::Storage`] for a fault.
#[allow(clippy::needless_pass_by_value)]
pub fn merge_category_group(
    connection: &mut Connection,
    command: MergeCategoryGroup,
) -> CoreResult<MergeCategoryGroupResult> {
    let (Some(source_id), Some(target_id)) = (&command.source_id, &command.target_id) else {
        return Err(refused(
            "merge_needs_two_groups",
            "a merge needs the group to merge away and the group to merge it into",
        ));
    };
    if source_id == target_id {
        return Err(refused(
            "merge_source_is_target",
            "a group cannot be merged into itself",
        ));
    }

    let write = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = db::now(&write)?;
    let owner = command.user_id.as_deref();
    let source = read_group(&write, source_id, owner, "away")?;
    let target = read_group(&write, target_id, owner, "into")?;
    let owner_id = source.user_id.clone();
    if target.user_id != owner_id {
        return Err(CoreError::refuse(
            "categories_belong_to_different_users",
            "categories belong to different users",
        ));
    }
    refuse_bad_groups(&write, &source, &target)?;

    let mut children: Vec<&PlannedChild> = command.plan.children.iter().collect();
    children.sort_by(|a, b| a.id.cmp(&b.id));
    refuse_stale_plan(&write, &source, &target, &children)?;
    let budgets_dropped = drop_budgets(
        &write,
        &owner_id,
        &source,
        &target,
        &command.plan.drop_budget_ids,
        &now,
    )?;
    refuse_taken_names(&write, &target, &children)?;

    let mut counts = Counts::default();
    let mut joined: i64 = 0;
    let mut moved: i64 = 0;
    for child in children {
        if let Some(join_id) = &child.join_id {
            counts.add(merge_within(&write, &child.id, join_id, Some(&owner_id), &now)?.counts);
            joined = joined.saturating_add(1);
        } else {
            move_across(&write, &owner_id, &child.id, &target.id, &now)?;
            moved = moved.saturating_add(1);
        }
    }
    let last = absorb(&write, &owner_id, &source, &target, &now)?;
    counts.add(last.counts);
    write.commit()?;

    let answer = GroupMergeAnswer {
        source_id: source.id,
        target_id: target.id,
        categories_joined: joined,
        categories_moved: moved,
        budgets_dropped,
        transactions: counts.transactions,
        split_lines: counts.split_lines,
        split_transactions: counts.split_transactions,
        budgets: counts.budgets,
        recurring: counts.recurring,
        expected_items: counts.expected_items,
        forecast_adjustments: counts.forecast_adjustments,
    };
    Ok(MergeCategoryGroupResult {
        answer,
        audit_seq: last.entry.seq,
        audit_row_hash: last.entry.row_hash,
    })
}

/// The house shape: the code, then the sentence the person needs.
fn refused(code: &'static str, sentence: &str) -> CoreError {
    CoreError::refuse(code, &format!("{code}: {sentence}"))
}

fn read_group(
    write: &rusqlite::Transaction<'_>,
    id: &str,
    owner: Option<&str>,
    which: &str,
) -> CoreResult<CategoryRow> {
    category::read_owned(write, id, owner)?.ok_or_else(|| {
        CoreError::Refused(
            Refusal::named("category_not_found", "category_not_found").with_hint(&format!(
                "The group being merged {which} no longer exists, or is not yours."
            )),
        )
    })
}

fn refuse_bad_groups(
    write: &rusqlite::Transaction<'_>,
    source: &CategoryRow,
    target: &CategoryRow,
) -> CoreResult<()> {
    if source.level != "sub" {
        return Err(refused(
            "merge_source_is_not_group",
            &format!("\"{}\" is not a group", source.name),
        ));
    }
    if target.level != "sub" {
        return Err(refused(
            "merge_target_is_not_group",
            &format!("\"{}\" is not a group", target.name),
        ));
    }
    if source.is_system
        || source.is_transfer_category
        || source.is_revaluation_category
        || source.is_unassigned_bucket
    {
        return Err(refused(
            "merge_source_is_system_category",
            &format!(
                "\"{}\" is a built-in group the app uses, so it cannot be merged away",
                source.name
            ),
        ));
    }
    if target.is_system
        || target.is_transfer_category
        || target.is_revaluation_category
        || target.is_unassigned_bucket
    {
        return Err(refused(
            "merge_target_is_system_category",
            &format!(
                "\"{}\" is a built-in group the app uses, so nothing can be merged into it",
                target.name
            ),
        ));
    }
    if !target.is_active {
        return Err(refused(
            "merge_target_inactive",
            &format!(
                "\"{}\" is hidden, so nothing can be filed under it. Pick a group that is in use",
                target.name
            ),
        ));
    }
    if target.kind != "both" && target.kind != source.kind {
        return Err(refused(
            "merge_direction_mismatch",
            &format!(
                "\"{}\" is an {} group and \"{}\" is an {} one. Merging across the two would \
                 file money on the wrong side of every report",
                source.name, source.kind, target.name, target.kind
            ),
        ));
    }
    // A group cannot be emptied into something inside itself.
    let inside: i64 = write.query_row(
        "WITH RECURSIVE up(id) AS (
           SELECT parent_id FROM categories WHERE id = ?1
           UNION
           SELECT c.parent_id FROM categories c JOIN up ON c.id = up.id
         )
         SELECT EXISTS (SELECT 1 FROM up WHERE id = ?2)",
        params![target.id, source.id],
        |record| record.get(0),
    )?;
    if inside != 0 {
        return Err(refused(
            "merge_target_is_inside_source",
            &format!(
                "\"{}\" is inside \"{}\", so the one cannot be merged into the other",
                target.name, source.name
            ),
        ));
    }
    Ok(())
}

/// The plan names what is really there: every category inside, once, and joins
/// only to categories in the other group.
fn refuse_stale_plan(
    write: &rusqlite::Transaction<'_>,
    source: &CategoryRow,
    target: &CategoryRow,
    children: &[&PlannedChild],
) -> CoreResult<()> {
    let stale = |name: &str| {
        refused(
            "merge_plan_out_of_date",
            &format!(
                "the categories in \"{name}\" have changed since this merge was laid out. \
                 Close it and look again"
            ),
        )
    };
    let inside = child_ids(write, &source.id)?;
    if !children
        .iter()
        .map(|child| child.id.as_str())
        .eq(inside.iter().map(String::as_str))
    {
        return Err(stale(&source.name));
    }
    let there = child_ids(write, &target.id)?;
    if children
        .iter()
        .filter_map(|child| child.join_id.as_ref())
        .any(|join| there.binary_search(join).is_err())
    {
        return Err(stale(&target.name));
    }
    Ok(())
}

fn child_ids(write: &rusqlite::Transaction<'_>, parent: &str) -> CoreResult<Vec<String>> {
    let mut statement =
        write.prepare("SELECT id FROM categories WHERE parent_id = ?1 ORDER BY id")?;
    let mut ids = Vec::new();
    for id in statement.query_map(params![parent], |record| record.get::<_, String>(0))? {
        ids.push(id?);
    }
    Ok(ids)
}

/// Two categories of one name cannot share a group, so the pair must be joined.
fn refuse_taken_names(
    write: &rusqlite::Transaction<'_>,
    target: &CategoryRow,
    children: &[&PlannedChild],
) -> CoreResult<()> {
    for child in children.iter().filter(|child| child.join_id.is_none()) {
        let taken: Option<String> = write
            .query_row(
                "SELECT m.name FROM categories m
                   JOIN categories t ON t.parent_id = ?1 AND t.name = m.name
                  WHERE m.id = ?2",
                params![target.id, child.id],
                |record| record.get(0),
            )
            .optional()?;
        if let Some(name) = taken {
            return Err(refused(
                "merge_name_taken",
                &format!(
                    "\"{}\" already has a category called \"{name}\". Join the two instead of \
                     moving it across",
                    target.name
                ),
            ));
        }
    }
    Ok(())
}

/// Remove the budgets the person chose not to keep: only ones this merge is
/// about, every one of them or the merge is refused.
fn drop_budgets(
    write: &rusqlite::Transaction<'_>,
    owner: &str,
    source: &CategoryRow,
    target: &CategoryRow,
    ids: &[String],
    now: &str,
) -> CoreResult<i64> {
    let wanted: BTreeSet<&String> = ids.iter().collect();
    let mut dropped: i64 = 0;
    for id in wanted {
        let about: i64 = write.query_row(
            "SELECT EXISTS (
               SELECT 1 FROM budgets b JOIN categories c
                   ON c.id = b.category OR c.id = b.category_id
                WHERE b.id = ?1 AND b.user_id = ?2
                  AND (c.id IN (?3, ?4) OR c.parent_id IN (?3, ?4)))",
            params![id, owner, source.id, target.id],
            |record| record.get(0),
        )?;
        if about == 0 {
            return Err(refused(
                "merge_plan_out_of_date",
                "a budget has changed since this merge was laid out. Close it and look again",
            ));
        }
        let before = budget::read(write, id)?;
        write.execute("DELETE FROM budgets WHERE id = ?1", params![id])?;
        audit::write(
            write,
            owner,
            "budget",
            id,
            Action::Delete,
            Some(&super::json_of(&before)?),
            None,
            now,
        )?;
        dropped = dropped.saturating_add(1);
    }
    Ok(dropped)
}

/// A category that joins nothing changes only the group it is in.
fn move_across(
    write: &rusqlite::Transaction<'_>,
    owner: &str,
    id: &str,
    target_id: &str,
    now: &str,
) -> CoreResult<()> {
    let before = super::create_category::read_back(write, id, owner)?;
    write.execute(
        "UPDATE categories SET parent_id = ?1, updated_at = ?2 WHERE id = ?3 AND user_id = ?4",
        params![target_id, now, id, owner],
    )?;
    let after = super::create_category::read_back(write, id, owner)?;
    audit::write(
        write,
        owner,
        "category",
        id,
        Action::Update,
        Some(&super::json_of(&before)?),
        Some(&super::json_of(&after)?),
        now,
    )?;
    Ok(())
}
