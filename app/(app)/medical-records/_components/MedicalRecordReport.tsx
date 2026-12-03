import { Heading } from "@/app/shared/ui/Typography";
import type { ClinicalRecord, Pet } from "../../_lib/data/types";
import { formatDay, formatSpecies } from "../../_lib/format";
import styles from "../record.module.css";

type ReportRow = readonly [label: string, value: string | undefined];

function ReportTable({
  title,
  rows,
}: {
  title: string;
  rows: readonly ReportRow[];
}) {
  return (
    <table className={styles.table}>
      <caption>{title}</caption>
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td>{value?.trim() ? value : "Not recorded"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function MedicalRecordReport({
  pet,
  record,
}: {
  pet: Pet;
  record: ClinicalRecord;
}) {
  return (
    <article className={styles.report} aria-labelledby="medical-record-title">
      <Heading id="medical-record-title" level={2} as="h1">
        {record.title}
      </Heading>
      <ReportTable
        title="Patient details"
        rows={[
          ["Name", pet.name],
          ["Species", formatSpecies(pet.species)],
          ["Breed", pet.breed],
          [
            "Date of birth",
            pet.birthDate ? formatDay(pet.birthDate) : undefined,
          ],
        ]}
      />
      <ReportTable
        title="Clinical record"
        rows={[
          ["Date", record.date ? formatDay(record.date) : undefined],
          ["Clinician", record.clinician],
          [
            "Status",
            record.status === "normal"
              ? "Passed / Normal"
              : record.status === "follow-up"
                ? "Follow-up advised"
                : undefined,
          ],
          ["Clinical summary", record.summary],
        ]}
      />
    </article>
  );
}
