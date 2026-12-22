// Feedback form. Saves to the Supabase "feedback" table (see supabase.js).
// Kept separate from app.js: it shares no state with the contract upload or chat.

(() => {
  const openBtn = document.getElementById('feedback-btn');
  const dialog = document.getElementById('feedback-dialog');
  const form = document.getElementById('feedback-form');
  const fields = document.getElementById('fb-fields');
  const closeBtn = document.getElementById('fb-close');
  const cancelBtn = document.getElementById('fb-cancel');
  const submitBtn = document.getElementById('fb-submit');
  const submitLabel = submitBtn.querySelector('.btn-label');
  const submitSpinner = submitBtn.querySelector('.spinner');
  const formError = document.getElementById('fb-form-error');
  const formErrorText = document.getElementById('fb-form-error-text');
  const success = document.getElementById('fb-success');
  const doneBtn = document.getElementById('fb-done');

  const ratingField = document.getElementById('fb-rating-field');
  const ratingInputs = [...form.querySelectorAll('input[name="rating"]')];
  const ratingError = document.getElementById('fb-rating-error');
  const comment = document.getElementById('fb-comment');
  const commentError = document.getElementById('fb-comment-error');
  const nameInput = document.getElementById('fb-name');
  const email = document.getElementById('fb-email');
  const emailError = document.getElementById('fb-email-error');

  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  let submitting = false;
  let attempted = false; // show errors live only after the first submit attempt

  // ---------- Save ----------
  // Resolves when saved, throws when it fails. Visitors can only insert feedback.
  function submitFeedback({ rating, comment, name, email }) {
    return db.insert('feedback', { rating, feedback: comment, name, email });
  }

  // ---------- Validation ----------
  function setFieldError(input, errorEl, message) {
    input.setAttribute('aria-invalid', message ? 'true' : 'false');
    errorEl.textContent = message;
    errorEl.hidden = !message;
  }

  function setRatingError(message) {
    ratingField.classList.toggle('is-invalid', Boolean(message));
    ratingInputs.forEach(r => r.setAttribute('aria-invalid', message ? 'true' : 'false'));
    ratingError.textContent = message;
    ratingError.hidden = !message;
  }

  // Returns the clean payload, or null after marking the invalid fields
  function validate() {
    const selected = ratingInputs.find(r => r.checked);
    const text = comment.value.trim();
    const mail = email.value.trim();
    let firstInvalid = null;

    setRatingError(selected ? '' : 'Choose a rating from 1 to 5.');
    if (!selected) firstInvalid ??= ratingInputs[0];

    setFieldError(comment, commentError, text ? '' : 'Enter your feedback.');
    if (!text) firstInvalid ??= comment;

    const badEmail = mail !== '' && !EMAIL_PATTERN.test(mail);
    setFieldError(email, emailError, badEmail ? 'Enter a valid email address, like name@example.com.' : '');
    if (badEmail) firstInvalid ??= email;

    if (firstInvalid) {
      firstInvalid.focus();
      return null;
    }
    return {
      rating: Number(selected.value),
      comment: text,
      name: nameInput.value.trim() || null,
      email: mail || null,
    };
  }

  // Re-check as the user fixes things, once they've tried to submit
  form.addEventListener('input', () => {
    if (!attempted || submitting) return;
    const selected = ratingInputs.some(r => r.checked);
    setRatingError(selected ? '' : 'Choose a rating from 1 to 5.');
    setFieldError(comment, commentError, comment.value.trim() ? '' : 'Enter your feedback.');
    const mail = email.value.trim();
    setFieldError(email, emailError,
      mail !== '' && !EMAIL_PATTERN.test(mail) ? 'Enter a valid email address, like name@example.com.' : '');
  });

  // ---------- States ----------
  function setSubmitting(on) {
    submitting = on;
    fields.disabled = on;
    cancelBtn.disabled = on;
    closeBtn.disabled = on;
    submitBtn.disabled = on;
    submitBtn.classList.toggle('is-loading', on);
    form.setAttribute('aria-busy', on ? 'true' : 'false');
    submitSpinner.hidden = !on;
    submitLabel.textContent = on ? 'Submitting…' : 'Submit feedback';
  }

  function showFormError(message) {
    formErrorText.textContent = message;
    formError.hidden = !message;
  }

  function resetForm() {
    form.reset();
    attempted = false;
    setRatingError('');
    setFieldError(comment, commentError, '');
    setFieldError(email, emailError, '');
    showFormError('');
    form.hidden = false;
    success.hidden = true;
  }

  // ---------- Open / close ----------
  function openDialog() {
    if (!success.hidden) resetForm(); // start fresh after a successful send
    dialog.showModal();
    (ratingInputs.find(r => r.checked) || ratingInputs[0]).focus();
  }

  function closeDialog() {
    if (submitting) return; // never close mid-submit
    dialog.close();
  }

  openBtn.addEventListener('click', openDialog);
  closeBtn.addEventListener('click', closeDialog);
  cancelBtn.addEventListener('click', closeDialog);
  doneBtn.addEventListener('click', closeDialog);

  // Esc key: blocked while submitting
  dialog.addEventListener('cancel', e => {
    if (submitting) e.preventDefault();
  });

  // Click on the dimmed backdrop closes (the dialog element itself is the backdrop area)
  dialog.addEventListener('click', e => {
    if (e.target === dialog) closeDialog();
  });

  // Focus goes back to the Feedback button
  dialog.addEventListener('close', () => openBtn.focus());

  // ---------- Submit ----------
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (submitting) return; // no duplicate submissions

    attempted = true;
    showFormError('');
    const payload = validate();
    if (!payload) return;

    setSubmitting(true);
    try {
      await submitFeedback(payload);
      setSubmitting(false);
      form.hidden = true;
      success.hidden = false;
      doneBtn.focus();
    } catch (err) {
      console.warn('Feedback was not saved:', err.message);
      setSubmitting(false);
      showFormError('We couldn’t send your feedback. Please try again.');
      submitBtn.focus();
    }
  });
})();
