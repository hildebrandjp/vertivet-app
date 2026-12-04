CREATE INDEX patients_clinic_name_idx ON patients (clinic_id, name, id);
CREATE UNIQUE INDEX appointments_patient_start_idx ON appointments (clinic_id, patient_id, starts_at);
CREATE INDEX appointments_clinic_start_idx ON appointments (clinic_id, starts_at, id);
