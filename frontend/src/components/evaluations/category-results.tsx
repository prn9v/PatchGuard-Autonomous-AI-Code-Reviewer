import { BarList } from "@/components/charts/bar-list";
import { ChartCard } from "@/components/charts/chart-card";
import { plural } from "@/lib/format";
import { formatPercent, GROUP, humanize } from "@/lib/metrics";
import { BUG_GROUPS, type BugGroup, type CategoryMetrics } from "@/types/analytics";

const nameOf = ({ group, bugCategory }: Pick<CategoryMetrics, "group" | "bugCategory">) => (bugCategory ? humanize(bugCategory) : GROUP[group]);

/** Detection by group and by kind of bug. A kind has only one or two pull requests, so its share is shown as a count. */
export function CategoryResults({ categories }: { categories: CategoryMetrics[] }) {
  const bugs = categories.filter(({ group }) => group !== "CLEAN");
  const groups = BUG_GROUPS.filter((group): group is Exclude<BugGroup, "CLEAN"> => group !== "CLEAN").flatMap((group) => {
    const members = bugs.filter((category) => category.group === group);
    const found = members.reduce((sum, { truePositives }) => sum + truePositives, 0);
    const expected = members.reduce((sum, { truePositives, falseNegatives }) => sum + truePositives + falseNegatives, 0);
    return expected === 0 ? [] : [{ group, found, expected, share: found / expected }];
  });
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <ChartCard
        title="Bugs found by group"
        description="Recall: bugs found, of all bugs in the group."
        empty={groups.length === 0 && "No result with bugs."}
        table={{
          columns: ["Group", "Found", "Bugs", "Recall"],
          rows: groups.map(({ group, found, expected, share }) => ({ key: group, cells: [GROUP[group], String(found), String(expected), formatPercent(share)] })),
        }}
      >
        <BarList
          max={1}
          items={groups.map(({ group, found, expected, share }) => ({ key: group, label: GROUP[group], note: `${found} of ${expected}`, value: share, text: formatPercent(share) }))}
        />
      </ChartCard>
      <ChartCard
        title="Bugs found by kind"
        empty={bugs.length === 0 && "No result with bugs."}
        table={{
          columns: ["Kind", "Found", "Missed", "Wrong findings"],
          rows: categories.map((category) => ({
            key: nameOf(category),
            cells: [nameOf(category), String(category.truePositives), String(category.falseNegatives), String(category.falsePositives)],
          })),
        }}
      >
        <ul className="grid gap-2 text-sm">
          {bugs.map((category) => (
            <li key={nameOf(category)} className="flex justify-between gap-4">
              <span>{nameOf(category)}</span>
              <span className="text-right text-muted-foreground tabular-nums">
                {category.truePositives} of {category.truePositives + category.falseNegatives} found
                {category.falsePositives > 0 && `, ${plural(category.falsePositives, "wrong finding")}`}
              </span>
            </li>
          ))}
        </ul>
      </ChartCard>
    </div>
  );
}
