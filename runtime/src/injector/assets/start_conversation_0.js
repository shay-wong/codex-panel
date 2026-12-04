// 保留原生页面执行的 JavaScript；主机协议及调度由 Rust 负责。
(() => {
        const root = Array.from(document.querySelectorAll(
          '[data-codex-composer-root][data-composer-placement="home"]'
        )).find((candidate) => candidate.getClientRects().length > 0);
        const conversationId = root
          ?.querySelector('[data-above-composer-conversation-id]')
          ?.getAttribute('data-above-composer-conversation-id')
          ?.trim() || "";
        const editor = Array.from(root?.querySelectorAll(
          '[data-codex-composer="true"][contenteditable="true"]'
        ) || []).find((candidate) => candidate.getClientRects().length > 0);
        if (!editor || conversationId) return false;
        const skills = __JSON_resolvedSkills__;
        const mentions = Array.from(editor.querySelectorAll("[skill-mention-name]"));
        if (mentions.length !== skills.length) return false;

        // Keep the rendered line breaks while comparing the draft separately from its Skill chips.
        const prefix = document.createRange();
        prefix.setStart(editor, 0);
        let text = editor.innerText || "";
        for (const [index, mention] of mentions.entries()) {
          const skill = skills[index];
          const name = mention.getAttribute("skill-mention-name") || "";
          const path = mention.getAttribute("skill-mention-path") || "";
          prefix.setEndBefore(mention);
          if (prefix.toString().trim()
            || (name !== skill.name && !name.endsWith(":" + skill.name))
            || (path !== skill.path && path !== skill.resolvedPath)) return false;
          prefix.setStartAfter(mention);

          const label = mention.innerText;
          text = text.trimStart();
          if (!label || !text.startsWith(label)) return false;
          text = text.slice(label.length);
        }
        if (text.trimStart() !== __JSON_instruction__) return false;
        editor.focus();
        return true;
      })()
