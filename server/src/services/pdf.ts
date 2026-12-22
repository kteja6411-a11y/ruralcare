import PDFDocument from 'pdfkit';

export interface PdfPrescriptionItem {
  medicine_name_snapshot: string;
  salt_snapshot: string;
  strength_snapshot: string;
  dosage_form_snapshot: string;
  schedule_pattern: string;
  food_instruction: string;
  duration_days: number;
  quantity: number;
  notes: string | null;
}

export interface PdfPrescriptionData {
  id: string;
  version: number;
  is_latest: boolean;
  correction_reason: string | null;
  signed_at: string | Date;
  doctor_name: string;
  doctor_specialty: string;
  doctor_reg_snapshot: string;
  doctor_council: string;
  patient_name: string;
  patient_age: number;
  patient_sex: string;
  general_advice: string | null;
  items: PdfPrescriptionItem[];
}

export function buildPrescriptionPdfBuffer(rx: PdfPrescriptionData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];

    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header
    doc.fillColor('#0B6B5D').fontSize(20).font('Helvetica-Bold').text('RuralCare (Demo)');
    doc
      .fillColor('#4B635E')
      .fontSize(10)
      .font('Helvetica')
      .text('DEMO PRESCRIPTION — FOR TELEMEDICINE TEST USE ONLY');

    doc.moveDown(0.75);
    doc
      .moveTo(48, doc.y)
      .lineTo(547, doc.y)
      .strokeColor('#CBE0DC')
      .lineWidth(1)
      .stroke();
    doc.moveDown(0.75);

    // Status / Version
    doc.fillColor('#10231F').fontSize(14).font('Helvetica-Bold').text(`Prescription · Version ${rx.version}`);
    if (!rx.is_latest) {
      doc
        .fillColor('#B3261E')
        .fontSize(10)
        .font('Helvetica-Bold')
        .text('SUPERSEDED: A newer corrected prescription version has been issued for this consultation.');
    }
    if (rx.correction_reason) {
      doc
        .fillColor('#4B635E')
        .fontSize(10)
        .font('Helvetica')
        .text(`Correction reason: ${rx.correction_reason}`);
    }

    doc.moveDown(0.5);
    doc.fillColor('#10231F').fontSize(10).font('Helvetica');
    doc.text(`Prescription ID: ${rx.id}`);
    doc.text(`Issued at: ${new Date(rx.signed_at).toISOString()}`);
    doc.text(`Patient: ${rx.patient_name} (${rx.patient_age} yrs, ${rx.patient_sex})`);
    doc.text(`Prescribed by: ${rx.doctor_name} (${rx.doctor_specialty})`);
    doc.font('Helvetica-Bold').text(`Reg. no: ${rx.doctor_reg_snapshot} · ${rx.doctor_council}`);
    doc.font('Helvetica');

    doc.moveDown(1);
    doc.fillColor('#0B6B5D').fontSize(12).font('Helvetica-Bold').text('Prescribed Medicines');
    doc.moveDown(0.4);

    rx.items.forEach((item, index) => {
      doc
        .fillColor('#10231F')
        .fontSize(11)
        .font('Helvetica-Bold')
        .text(
          `${index + 1}. ${item.medicine_name_snapshot} (${item.salt_snapshot}) · ${item.strength_snapshot} ${item.dosage_form_snapshot}`
        );
      doc
        .fillColor('#4B635E')
        .fontSize(10)
        .font('Helvetica')
        .text(
          `   ${item.schedule_pattern} · ${item.food_instruction} · ${item.duration_days} days · Qty: ${item.quantity}`
        );
      if (item.notes) {
        doc.text(`   Note: ${item.notes}`);
      }
      doc.moveDown(0.4);
    });

    if (rx.general_advice) {
      doc.moveDown(0.4);
      doc.fillColor('#0B6B5D').fontSize(11).font('Helvetica-Bold').text('Doctor Advice');
      doc.fillColor('#10231F').fontSize(10).font('Helvetica').text(rx.general_advice);
    }

    doc.moveDown(1.2);
    doc
      .rect(48, doc.y, 499, 44)
      .fillAndStroke('#FDF0D5', '#E5C98B');
    doc
      .fillColor('#10231F')
      .fontSize(10)
      .font('Helvetica-Bold')
      .text('Pharmacist check needed: Your order ships only after pharmacist approval.', 60, doc.y + 15);

    doc.end();
  });
}
