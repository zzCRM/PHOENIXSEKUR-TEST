export async function cleanupLot6CompanyRows(prisma, companies) {
  await prisma.notificationDelivery.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.alertEscalation.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.alertAcknowledgement.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.alertAssignment.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.alertEvent.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.operationalAlert.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.alertRule.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.supervisionPolicy.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.onCallSchedule.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.deviceHeartbeat.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.operationalSnapshot.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.randomRoundPlan.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.supervisionReportSchedule.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.agentQualification.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.qualification.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.vacationAssignment.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.siteGeofence.deleteMany({ where: { companyId: { in: companies } } });
}
