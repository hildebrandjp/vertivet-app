import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { routeTo } from "@/app/shared/config/routes";
import { TextLink } from "@/app/shared/ui/TextLink";
import { getPets } from "../../../_lib/data/pets";
import { MedicalRecordReport } from "../../_components/MedicalRecordReport";
import { RecordDownloads } from "../../_components/RecordDownloads";
import styles from "../../record.module.css";

export const metadata: Metadata = { title: "Medical Record Detail · VertiVet" };

type RecordPageProps = PageProps<"/medical-records/[petId]/[recordId]">;

async function RecordDetail({ params }: RecordPageProps) {
  const [{ petId, recordId }, pets] = await Promise.all([params, getPets()]);
  const pet = pets.find((item) => item.id === petId);
  const record = pet?.clinicalRecords?.find((item) => item.id === recordId);
  if (!pet || !record) notFound();

  return (
    <div className={styles.page} data-print-records>
      <TextLink className={styles.controls} href={routeTo.petRecords(pet.id)}>
        Back to {pet.name}’s medical records
      </TextLink>
      <RecordDownloads>
        <MedicalRecordReport pet={pet} record={record} />
      </RecordDownloads>
    </div>
  );
}

export default function MedicalRecordPage(props: RecordPageProps) {
  return (
    <Suspense fallback={<output>Loading medical record…</output>}>
      <RecordDetail {...props} />
    </Suspense>
  );
}
