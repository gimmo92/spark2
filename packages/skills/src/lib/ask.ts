import { PERSON_COLUMNS, personRow, type AskContext, type AskSource, type AskTable } from "@spark/core";
import { expectedLevel, type Skill } from "./skills";

/** Skills table of Ask my data: the skills expected of each active person. */
function tables(ctx: AskContext): AskTable[] {
  const skills = (ctx.data.skills ?? []) as Skill[];
  return [
    {
      id: "competenze",
      label: "Competenze attese",
      hint: "Una riga per persona attiva e competenza che il suo ruolo richiede, con il livello atteso (non quello raggiunto)",
      columns: [
        ...PERSON_COLUMNS,
        { key: "competenza", label: "Competenza", type: "categoria" },
        { key: "categoria", label: "Categoria", type: "categoria" },
        { key: "livello_atteso", label: "Livello atteso", type: "numero" },
      ],
      rows: ctx.users
        .filter((u) => u.status === "attivo")
        .flatMap((u) =>
          skills.flatMap((s) => {
            const e = expectedLevel(s, u);
            return e ? [{ ...personRow(ctx, u.id), competenza: s.name, categoria: s.category, livello_atteso: e.level }] : [];
          }),
        ),
    },
  ];
}

export const skillsAsk: AskSource = { tables };
