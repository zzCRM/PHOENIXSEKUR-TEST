export async function cleanupLot7CompanyRows(prisma, companies) {
  await prisma.ptiLatencySample.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.ptiDelivery.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.ptiIntervention.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.ptiEscalation.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.ptiAcknowledgement.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.ptiAlertEvent.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.ptiCheckIn.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.ptiPreAlert.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.ptiCriticalJob.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.ptiAlert.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.ptiDeviceState.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.ptiProtectionSession.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.ptiPolicy.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.ptiTestSession.deleteMany({ where: { companyId: { in: companies } } });
}
