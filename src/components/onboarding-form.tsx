import { createWorkspace } from "@/app/auth/actions";

export function OnboardingForm() {
  return (
    <form action={createWorkspace} className="mt-8 space-y-5">
      <label className="block">
        <span className="text-sm font-medium text-slate-700">Workspace name</span>
        <input name="organizationName" required minLength={2} maxLength={120} className="mt-2 h-11 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/10" placeholder="e.g. Bricks & Frame" />
      </label>
      <label className="block">
        <span className="text-sm font-medium text-slate-700">Business name</span>
        <input name="businessName" required minLength={2} maxLength={160} className="mt-2 h-11 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/10" placeholder="The name customers know your business by" />
      </label>
      <label className="block">
        <span className="text-sm font-medium text-slate-700">Industry <span className="font-normal text-slate-400">(optional)</span></span>
        <select name="industry" defaultValue="" className="mt-2 h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/10">
          <option value="">Select an industry</option>
          <option value="Fashion and apparel">Fashion and apparel</option>
          <option value="E-commerce and retail">E-commerce and retail</option>
          <option value="Professional services">Professional services</option>
          <option value="Marketing and creative agency">Marketing and creative agency</option>
          <option value="Education">Education</option>
          <option value="Other">Other</option>
        </select>
      </label>
      <button type="submit" className="flex h-11 w-full items-center justify-center rounded-lg bg-brand px-4 text-sm font-semibold text-white transition hover:bg-brand-dark">Create workspace</button>
    </form>
  );
}
