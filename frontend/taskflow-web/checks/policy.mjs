// Collect only the directive, never addresses or snippets from the document.
export async function observePolicy(page, record) {
  await page.exposeFunction('recordPolicyViolation', record);
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) =>
      window.recordPolicyViolation(event.effectiveDirective),
    );
  });
}
