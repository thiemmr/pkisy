import { expect, test } from "@playwright/test";

const id = "a1111111-1111-4111-8111-111111111111";
const modes = ["most_likely", "knows_me", "role_test"] as const;
const people = [
  { id: "p1", nickname: "Alex", is_host: true, status: "ACTIVE" },
  { id: "p2", nickname: "Sam", is_host: false, status: "ACTIVE" },
];
const rules = {
  most_likely: "Anonymous voting.",
  knows_me: "Once both players finish,",
  role_test: "Private answers.",
};
function result(mode: (typeof modes)[number], publicView = false) {
  const q = {
    question_id: "q1",
    content: "Who will plan the trip?",
    order: 1,
    counts: people.map((p) => ({
      participant_id: p.id,
      nickname: p.nickname,
      votes: 1,
    })),
    winner_ids: ["p1", "p2"],
    winner_names: ["Alex", "Sam"],
    max_votes: 1,
    total_votes: 2,
    entropy: 1,
    // Even legacy client fixtures must not cause anonymous UI attribution.
    choices: [
      {
        voter_id: "p1",
        voter_name: "PRIVATE_VOTER_MARKER",
        target_name: "Sam",
      },
    ],
  };
  const common = {
    room_id: id,
    title: "Privacy game",
    game_mode: mode,
    language: "en",
    participant_count: 2,
    question_count: 1,
    room_status: "FINISHED",
    public_view: publicView,
    analysis: { status: "not_generated", analysis_version: null, data: null },
  };
  if (mode === "most_likely")
    return {
      ...common,
      summary_names: ["Alex"],
      participants: people.map((p) => ({
        participant_id: p.id,
        nickname: p.nickname,
        total_votes: 1,
        tags: [],
        won_questions: [],
      })),
      questions: publicView ? [] : [q],
      highest_consensus: q,
      highest_consensus_ties: [q],
      biggest_disagreement: q,
      biggest_disagreement_ties: [q],
    };
  if (mode === "knows_me")
    return {
      ...common,
      participants: people.map((p) => ({
        participant_id: p.id,
        nickname: p.nickname,
        subject_nickname: p.id === "p1" ? "Sam" : "Alex",
        knowledge_of_other: { correct: 1, total: 1, ratio: 1 },
        categories: {},
        best_categories: [],
        weakest_categories: [],
      })),
      categories: [],
      mutual_matches: [],
      mutual_misses: [],
      one_sided_matches: [],
      largest_gaps: [],
      questions: publicView
        ? []
        : [
            {
              question_id: "q1",
              content: "Favorite place?",
              comparisons: [
                {
                  participant_id: "p1",
                  nickname: "Alex",
                  subject_nickname: "Sam",
                  guessed_option: "Beach",
                  actual_option: "Mountains",
                  correct: false,
                },
              ],
            },
          ],
    };
  return {
    ...common,
    participants: people.map((p) => ({
      participant_id: p.id,
      nickname: p.nickname,
      dimensions: { action: 50 },
      raw_dimensions: { action: 1 },
      top_dimensions: ["action"],
      lowest_dimensions: ["action"],
      relative_ranks: { action: 1 },
    })),
    dimension_definitions: [{ id: "action", name: "Action" }],
    dimension_ranges: { action: { min: 0, max: 2 } },
    group_patterns: {
      averages: { action: 50 },
      highest_group_dimensions: ["action"],
      lowest_group_dimensions: ["action"],
      similar_profiles: true,
    },
  };
}

for (const mode of modes)
  for (const width of [390, 1280]) {
    test(`${mode} shows only applicable privacy notices and permitted results at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        ({ mode }) => {
          localStorage.setItem("game:language", "en");
          sessionStorage.setItem(
            "designer:draft",
            JSON.stringify({
              draft_id: "privacy-draft",
              draft_token: "x".repeat(48),
              expires_at: Math.floor(Date.now() / 1000) + 3600,
              summary: {
                title: "Privacy game",
                description: "A game for friends",
                language: "en",
                game_mode: mode,
                gameplay: "Set up, invite and play together.",
                question_count: 1,
                tone: "friendly",
                min_participants: 2,
                max_participants: 2,
                adaptation_note: null,
              },
            }),
          );
        },
        { mode },
      );
      let playing = false;
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route(`**/api/rooms/${id}**`, (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith("/events"))
          return route.fulfill({ status: 202, json: {} });
        if (path.endsWith("/result") || path.endsWith("/share"))
          return route.fulfill({ json: result(mode, path.endsWith("/share")) });
        return route.fulfill({
          json: {
            id,
            title: "Privacy game",
            language: "en",
            room_code: "PRIVACY1",
            game_mode: mode,
            gameplay: "Set up, invite and play together.",
            status: playing ? "PLAYING" : "WAITING",
            version: 1,
            mode_phase: mode === "knows_me" ? "SELF_ANSWER" : "ANSWERING",
            host_participant_id: "p1",
            participants: people,
            questions: playing
              ? [
                  {
                    id: "q1",
                    content: "Your first choice?",
                    order: 1,
                    type:
                      mode === "most_likely"
                        ? "player_vote"
                        : mode === "knows_me"
                          ? "self_choice"
                          : "single_choice",
                    options: [
                      { id: "A", text: "First" },
                      { id: "B", text: "Second" },
                    ],
                  },
                ]
              : [],
            question_count: 1,
            finished_count: 0,
            min_participants: 2,
            max_participants: 2,
            me: {
              id: "p1",
              is_host: true,
              status: "ACTIVE",
              phase_complete: false,
              answers: [],
            },
          },
        });
      });
      for (const path of [
        "/create/preview",
        `/room/${id}`,
        `/play/${id}`,
        `/result/${id}`,
        `/share/${id}`,
      ]) {
        if (path.startsWith("/play/")) playing = true;
        await page.goto(path);
        const expected =
          mode === "knows_me" && path.startsWith("/share/")
            ? "Public sharing shows scores"
            : rules[mode];
        if (
          mode === "role_test" ||
          path === "/create/preview" ||
          path.startsWith("/room/")
        ) {
          await expect(page.locator(".answer-privacy")).toHaveCount(0);
          if (path === "/create/preview")
            await expect(
              page.locator(".game-summary-details"),
            ).not.toContainText("Answer visibility");
        } else {
          await expect(page.locator(".answer-privacy")).toContainText(expected);
        }
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await expect(page.locator("body")).not.toContainText(
          "PRIVATE_VOTER_MARKER",
        );
        if (path.startsWith("/result/") && mode === "most_likely") {
          await expect(page.locator(".disagreement .vote-row")).toHaveCount(2);
          await expect(
            page.locator(".choices-list, .detail-choices"),
          ).toHaveCount(0);
        }
        if (path.startsWith("/result/") && mode === "knows_me") {
          await page.locator(".all-results details summary").click();
          await expect(page.locator(".all-results")).toContainText("Beach");
          await expect(page.locator(".all-results")).toContainText("Mountains");
        }
        if (path.startsWith("/share/") && mode === "knows_me") {
          await expect(page.locator("body")).not.toContainText("Beach");
          await expect(page.locator("body")).not.toContainText("Mountains");
        }
      }
      await page.screenshot({
        path: `../artifacts/privacy-${mode}-${width}.png`,
        fullPage: true,
      });
      expect(errors).toEqual([]);
    });
  }

test("legacy analysis explains privacy migration without claiming the provider failed", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("game:language", "en"));
  await page.route(`**/api/rooms/${id}/result`, (route) =>
    route.fulfill({
      json: {
        ...result("most_likely"),
        analysis: {
          status: "failed",
          analysis_version: null,
          data: null,
          error_code: "privacy_updated",
        },
      },
    }),
  );
  await page.route(`**/api/rooms/${id}/events`, (route) =>
    route.fulfill({ status: 202, json: {} }),
  );
  await page.goto(`/result/${id}`);
  await expect(page.locator(".analysis-status")).toContainText(
    "Voting privacy has been updated.",
  );
  await expect(page.locator(".analysis-status button")).toBeVisible();
});
