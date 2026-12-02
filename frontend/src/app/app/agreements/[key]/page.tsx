import { AgreementDetailsScreen } from "@/components/agreement/AgreementDetailsScreen";

export default async function AgreementDetailsPage({
  params,
}: {
  params: Promise<{ key: string }>;
}) {
  const { key } = await params;
  return <AgreementDetailsScreen agreementKey={key} />;
}
