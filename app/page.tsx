import { requireChatGPTUser } from "./chatgpt-auth";
import MailWorkspace from "./workspace";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await requireChatGPTUser("/");
  return <MailWorkspace accountEmail={user.email} />;
}
