"use client";

import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export interface ChartTable {
  columns: string[];
  rows: { key: string; cells: string[] }[];
}

/** A chart with the same numbers as a table, for screen readers and for exact values. */
export function ChartCard({
  title,
  description,
  table,
  empty,
  children,
}: {
  title: string;
  description?: string;
  table: ChartTable;
  /** Shown in place of the chart when there is nothing to draw. */
  empty?: string | false;
  children: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <Card className="min-w-0">
      <CardHeader>
        <div>
          <CardTitle>{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        {!empty && (
          <Button variant="ghost" size="sm" className="-my-1.5 -mr-3" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>
            {asTable ? "Show chart" : "Show table"}
          </Button>
        )}
      </CardHeader>
      {empty ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">{empty}</p>
      ) : asTable ? (
        <div className="max-h-72 overflow-y-auto border-t">
          <DataTable {...table} />
        </div>
      ) : (
        <CardContent>{children}</CardContent>
      )}
    </Card>
  );
}

export function DataTable({ columns, rows }: ChartTable) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {columns.map((column, index) => (
            <TableHead key={column} className={index > 0 ? "text-right" : undefined}>
              {column}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ key, cells }) => (
          <TableRow key={key}>
            {cells.map((cell, index) => (
              <TableCell key={columns[index]} className={index > 0 ? "text-right tabular-nums" : undefined}>
                {cell}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
