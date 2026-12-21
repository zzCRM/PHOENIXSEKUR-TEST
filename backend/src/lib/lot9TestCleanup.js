export async function cleanupLot9CompanyRows(prisma, companies) {
  await prisma.hrSensitiveAccess.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrCostRate.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrPayrollExport.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrPayrollVariable.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrPayrollPeriod.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrTimesheetCorrection.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrTimesheet.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrReplacementRequest.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrRecurrenceTemplate.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrAgentOccupancy.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrPlanningAck.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrPlanningPublication.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrPlanningVersion.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrPlanningPeriod.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrWorkTimePolicy.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrLaborRuleVersion.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrAbsenceRecord.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrLeaveRequest.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrAgentAvailability.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrTrainingRecord.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrProfessionalCard.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrContractAmendment.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.hrEmploymentContract.deleteMany({ where: { companyId: { in: companies } } });
}
