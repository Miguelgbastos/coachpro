#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
require("dotenv").config();
const { createClient } = require("@supabase/supabase-js");

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são obrigatórios.");
  process.exit(1);
}

const supabase = createClient(url, key);

const BUCKETS = [
  { jsonKey: "perguntas_base_rapida", mode: "quick", scope: "shared" },
  { jsonKey: "perguntas_base_completo", mode: "full", scope: "shared" },
  { jsonKey: "perguntas_exclusivas_rapido", mode: "quick", scope: "exclusive" },
  { jsonKey: "perguntas_exclusivas_completo", mode: "full", scope: "exclusive" },
];

const isQuestion = (x) =>
  x &&
  typeof x === "object" &&
  typeof x.id === "string" &&
  typeof x.bloco === "string" &&
  typeof x.answerKey === "string" &&
  typeof x.label === "string";

const main = async () => {
  const { data: fqRows, error: fqErr } = await supabase
    .from("frameworks_questions")
    .select("*")
    .order("display_order", { ascending: true });

  if (fqErr) {
    console.error("frameworks_questions:", fqErr.message);
    process.exit(1);
  }

  const { data: existingCq } = await supabase
    .from("configuration_questions")
    .select("legacy_question_id, mode");

  const existingKeys = new Set(
    (existingCq ?? [])
      .filter((r) => r.legacy_question_id)
      .map((r) => `${r.mode}:${r.legacy_question_id}`),
  );

  const sharedSeen = new Set();
  let insertedGroups = 0;
  let insertedQuestions = 0;

  for (const fq of fqRows ?? []) {
    const frameworkId = fq.id;

    for (const bucket of BUCKETS) {
      const raw = fq[bucket.jsonKey];
      if (!Array.isArray(raw)) continue;

      for (let sortOrder = 0; sortOrder < raw.length; sortOrder += 1) {
        const q = raw[sortOrder];
        if (!isQuestion(q)) continue;

        const dedupeKey = `${bucket.mode}:${q.id}`;
        if (bucket.scope === "shared") {
          if (sharedSeen.has(dedupeKey)) continue;
          sharedSeen.add(dedupeKey);
        }

        if (existingKeys.has(dedupeKey)) continue;

        const groupKey =
          bucket.scope === "shared"
            ? `shared_${bucket.mode}_${q.bloco}_${q.answerKey}`
            : `exclusive_${bucket.mode}_${frameworkId}_${q.bloco}_${q.answerKey}`;

        let groupId;
        const { data: existingGroup } = await supabase
          .from("question_groups")
          .select("id")
          .eq("key", groupKey)
          .maybeSingle();

        if (existingGroup?.id) {
          groupId = existingGroup.id;
        } else {
          const { data: groupRow, error: groupErr } = await supabase
            .from("question_groups")
            .insert({
              key: groupKey,
              title: q.label.slice(0, 120),
              scope: bucket.scope,
              mode: bucket.mode,
              bloco: q.bloco,
              framework_id: bucket.scope === "exclusive" ? frameworkId : null,
            })
            .select("id")
            .single();

          if (groupErr || !groupRow?.id) {
            console.warn("question_group skip:", groupKey, groupErr?.message);
            continue;
          }
          groupId = groupRow.id;
          insertedGroups += 1;
        }

        const { error: cqErr } = await supabase.from("configuration_questions").insert({
          question_group_id: groupId,
          framework_id: bucket.scope === "exclusive" ? frameworkId : null,
          scope: bucket.scope,
          mode: bucket.mode,
          bloco: q.bloco,
          legacy_question_id: q.id,
          answer_key: q.answerKey,
          label: q.label,
          type: q.type ?? "textLong",
          options: q.options ?? null,
          required: q.required === true,
          placeholder: q.placeholder ?? null,
          help_text: q.helpText ?? null,
          sort_order: sortOrder,
          metadata: { source: "frameworks_questions", framework_code: fq.code },
        });

        if (cqErr) {
          console.warn("configuration_question skip:", q.id, cqErr.message);
          continue;
        }

        existingKeys.add(dedupeKey);
        insertedQuestions += 1;
      }
    }
  }

  console.log(
    `Seed concluído: +${insertedGroups} grupos, +${insertedQuestions} perguntas.`,
  );
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
