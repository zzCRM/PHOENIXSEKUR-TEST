export async function cleanupLot4CompanyRows(prisma, companies) {
  await prisma.$executeRawUnsafe('ALTER TABLE main_courante_events DISABLE TRIGGER USER');
  await prisma.$executeRawUnsafe('ALTER TABLE main_courante_corrections DISABLE TRIGGER USER');
  await prisma.roundIdempotency.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.roundAnomaly.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.roundScan.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.roundRun.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.roundAssignment.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.roundSchedule.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.roundCheckpoint.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.roundTemplateVersion.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.roundTemplate.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.instructionAcknowledgement.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.instructionVersion.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.instruction.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.incidentAction.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.incidentCase.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.mainCouranteCorrection.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.mainCouranteEvent.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.eventCategory.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.$executeRawUnsafe('ALTER TABLE main_courante_events ENABLE TRIGGER USER');
  await prisma.$executeRawUnsafe('ALTER TABLE main_courante_corrections ENABLE TRIGGER USER');
}
